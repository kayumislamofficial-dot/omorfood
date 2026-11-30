import { type Product } from '../types/store';
import { normalizeBarcode } from './format';

export interface ProductIndex {
  byBarcode: Map<string, Product>;
  searchable: { product: Product; hay: string }[];
}

export function buildProductIndex(products: Product[]): ProductIndex {
  const byBarcode = new Map<string, Product>();
  const searchable: { product: Product; hay: string }[] = new Array(products.length);

  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    if (p.barcode) {
      byBarcode.set(p.barcode.toLowerCase(), p);
    }
    searchable[i] = {
      product: p,
      hay: `${p.searchKeywords} ${p.nameBn} ${p.nameEn} ${p.barcode}`.toLowerCase(),
    };
  }

  return { byBarcode, searchable };
}

export function lookupProductByBarcode(index: ProductIndex, rawBarcode: string): Product | undefined {
  const cleaned = normalizeBarcode(rawBarcode).toLowerCase();
  if (!cleaned) return undefined;
  return index.byBarcode.get(cleaned);
}

export function searchProductsIndexed(
  index: ProductIndex,
  query: string,
  categoryId: string
): Product[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    if (categoryId === 'all') return index.searchable.map((s) => s.product);
    const out: Product[] = [];
    for (let i = 0; i < index.searchable.length; i++) {
      if (index.searchable[i].product.categoryId === categoryId) {
        out.push(index.searchable[i].product);
      }
    }
    return out;
  }

  // Exact barcode instant hit first
  const exact = index.byBarcode.get(q);
  const tokens = q.split(/\s+/).filter(Boolean);
  const results: Product[] = [];
  if (exact && (categoryId === 'all' || exact.categoryId === categoryId)) {
    results.push(exact);
  }

  for (let i = 0; i < index.searchable.length; i++) {
    const entry = index.searchable[i];
    if (exact && entry.product.id === exact.id) continue;
    if (categoryId !== 'all' && entry.product.categoryId !== categoryId) continue;
    let allMatch = true;
    for (let t = 0; t < tokens.length; t++) {
      if (!entry.hay.includes(tokens[t])) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      results.push(entry.product);
    }
  }

  return results;
}
