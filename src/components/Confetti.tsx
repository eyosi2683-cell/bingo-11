import { useEffect, useState } from "react";
import { motion } from "motion/react";

interface Particle {
  id: number;
  x: number;
  y: number;
  size: number;
  color: string;
  delay: number;
  duration: number;
  angle: number;
}

const CONFETTI_COLORS = [
  "#ecbb11", // Casino Gold
  "#fce263", // Light Gold
  "#facf31", // Mid Gold
  "#cc9707", // Dark Gold
  "#496eb6", // Navy Blue Accent
  "#e11d48", // Emerald Red
  "#10b981", // Fortune Green
  "#ffffff", // White shine
];

export default function Confetti() {
  const [particles, setParticles] = useState<Particle[]>([]);

  useEffect(() => {
    const generated: Particle[] = Array.from({ length: 80 }).map((_, i) => {
      const size = Math.random() * 12 + 8; // width/height size
      const x = Math.random() * 100; // start horizontal %
      const y = -20 - Math.random() * 30; // start height negative
      const color = CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
      const delay = Math.random() * 4;
      const duration = Math.random() * 5 + 4; // fall duration in seconds
      const angle = Math.random() * 360; // rotation angle
      
      return {
        id: i,
        x,
        y,
        size,
        color,
        delay,
        duration,
        angle
      };
    });
    setParticles(generated);
  }, []);

  return (
    <div className="fixed inset-0 pointer-events-none z-50 overflow-hidden">
      {particles.map(p => (
        <motion.div
          key={p.id}
          className="absolute rounded-sm opacity-90 shadow-md"
          style={{
            left: `${p.x}%`,
            width: p.size,
            height: p.size / (Math.random() > 0.5 ? 1.5 : 1),
            backgroundColor: p.color,
          }}
          initial={{ y: `${p.y}vh`, rotate: p.angle, opacity: 0 }}
          animate={{
            y: "110vh",
            rotate: p.angle + 720,
            opacity: [0, 0.9, 0.9, 0],
          }}
          transition={{
            duration: p.duration,
            delay: p.delay,
            repeat: Infinity,
            ease: "linear",
          }}
        />
      ))}
    </div>
  );
}
