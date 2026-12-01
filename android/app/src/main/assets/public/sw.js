/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "18fec2642ade3350dbc0e531d9bff71c"
  }, {
    "url": "pwa-512x512.png",
    "revision": "1431d4e189468ac78e80dda8a825342a"
  }, {
    "url": "pwa-192x192.png",
    "revision": "f192137bca6807f32d3560b0e0e3738b"
  }, {
    "url": "index.html",
    "revision": "8700365418a34468b7118ef5cb3ed45d"
  }, {
    "url": "icon.svg",
    "revision": "581a05c8baa453b5a548227d2404f8c2"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "91fa37513427fb4d5ffce52868e90cc3"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-BxWiwuEd.js",
    "revision": null
  }, {
    "url": "assets/purify.es-BQJV6A36.js",
    "revision": null
  }, {
    "url": "assets/index.es-wSryOjOi.js",
    "revision": null
  }, {
    "url": "assets/index-DmwmkaGk.css",
    "revision": null
  }, {
    "url": "assets/index-BY2OUOxF.js",
    "revision": null
  }, {
    "url": "assets/aistudio/image_f1ce4deb.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_d2221ce2.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_c884a222.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_aca1a71a.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_a92abdab.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_98f1cfbd.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_82b3af6a.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_7bef779f.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_75ac9383.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_330eb67d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_289a46f5.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_22a54098.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_00a6996f.png",
    "revision": null
  }, {
    "url": "assets/aistudio/e2e2d124-1820-405f-8636-27d030dc4d1d_2c6826c5.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "91fa37513427fb4d5ffce52868e90cc3"
  }, {
    "url": "icon.svg",
    "revision": "581a05c8baa453b5a548227d2404f8c2"
  }, {
    "url": "pwa-192x192.png",
    "revision": "f192137bca6807f32d3560b0e0e3738b"
  }, {
    "url": "pwa-512x512.png",
    "revision": "1431d4e189468ac78e80dda8a825342a"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "18fec2642ade3350dbc0e531d9bff71c"
  }, {
    "url": "manifest.webmanifest",
    "revision": "a96416d00f97c0836305d8f27362fac3"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
