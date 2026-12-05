import { motion } from "motion/react";

/** Static 2D Career Core used when WebGL is unavailable. */
export default function CoreFallback() {
  return (
    <div className="pointer-events-none fixed inset-0 flex items-start justify-center pt-[12vh] md:items-center md:justify-end md:pt-0 md:pr-[10vw]">
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 1.2, ease: "easeOut" }}
        className="relative size-[240px] md:size-[420px]"
      >
        <div className="absolute inset-[-30%] rounded-full bg-[radial-gradient(circle,oklch(0.6_0.15_250/0.25),transparent_65%)]" />
        <div className="absolute inset-0 rounded-full border border-primary/20 bg-[radial-gradient(circle_at_32%_28%,oklch(0.85_0.08_215/0.55),oklch(0.32_0.1_265/0.6)_45%,oklch(0.16_0.04_265/0.9)_75%)] shadow-[inset_0_0_60px_oklch(0.8_0.115_220/0.35),0_0_80px_-20px_oklch(0.8_0.115_220/0.6)]" />
        <div className="absolute inset-[-8%] rounded-full border border-primary/15 [transform:rotateX(70deg)_rotateZ(20deg)]" />
        <div className="absolute inset-[-16%] rounded-full border border-[oklch(0.68_0.16_285/0.2)] [transform:rotateX(75deg)_rotateZ(-30deg)]" />
        <div className="absolute inset-[44%] rounded-full bg-[oklch(0.95_0.03_220)] shadow-[0_0_40px_10px_oklch(0.8_0.115_220/0.6)]" />
      </motion.div>
    </div>
  );
}
