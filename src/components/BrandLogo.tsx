import { motion } from 'motion/react';

export const OMAR_FOOD_LOGO_SRC =
  '/assets/aistudio/e2e2d124-1820-405f-8636-27d030dc4d1d_2c6826c5.png';

export function OmorFoodMark({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <div
      className={`rounded-2xl bg-white p-0.5 shadow-sm border border-emerald-200/80 overflow-hidden flex items-center justify-center ${className}`}
    >
      <img
        src={OMAR_FOOD_LOGO_SRC}
        alt="OMAR FOOD লোগো"
        className="w-full h-full object-contain rounded-xl select-none"
        draggable={false}
      />
    </div>
  );
}

export function SplashLoadingScreen({ subtitle = 'লোড হচ্ছে...' }: { subtitle?: string }) {
  return (
    <div className="fixed inset-0 z-50 bg-gradient-to-br from-blue-900 via-blue-800 to-blue-700 flex flex-col items-center justify-center px-6 text-white">
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center text-center"
      >
        <div className="p-2 rounded-3xl bg-white shadow-2xl mb-4 border-2 border-emerald-500/40">
          <img
            src={OMAR_FOOD_LOGO_SRC}
            alt="OMAR FOOD লোগো"
            className="w-24 h-24 object-contain rounded-2xl select-none"
            draggable={false}
          />
        </div>

        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
          OMAR FOOD
        </h1>
        <p className="text-sm text-blue-100 mt-1 font-medium">
          ওমর ফুড · কালীবাড়ী, ঠাকুরগাঁও
        </p>

        <div className="mt-6 w-40 h-1.5 bg-white/20 rounded-full overflow-hidden">
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: '100%' }}
            transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
            className="w-1/2 h-full bg-white rounded-full"
          />
        </div>
        <p className="text-xs text-blue-100/90 mt-2.5">{subtitle}</p>
      </motion.div>
    </div>
  );
}
