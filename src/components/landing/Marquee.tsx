const ROW_A = ['Dijkstra', 'किरचॉफ', 'Eigenvalue', 'मेमोइज़ेशन', 'Big-O', 'கணிதம்', 'Priority Queue', 'मराठी', 'Laplace', 'λ', 'Recursion', 'हिन्दी', 'KVL', 'தமிழ்', 'Fourier'];
const ROW_B = ['“Ruko, graph dikhao!”', '“हे closed loop मध्ये कसं?”', '“Simple-ஆ சொல்லுங்க”', '“Ek baar aur samjhao”', '“O(n log n) kyun?”', '“KCL की KVL?”'];

function Row({ items, className, dark }: { items: string[]; className: string; dark?: boolean }) {
  const all = [...items, ...items];
  return (
    <div className={`flex w-max ${className}`}>
      {all.map((t, i) => (
        <span key={i} className="indic flex items-center gap-6 whitespace-nowrap px-6">
          {t}
          <span className={`inline-block h-2 w-2 rotate-45 ${dark ? 'bg-oat/40' : 'bg-white/50'}`} />
        </span>
      ))}
    </div>
  );
}

/** Two crossed ribbons of code-mixed STEM vocabulary scrolling in opposite directions. */
export function Marquee() {
  return (
    <section aria-label="STEM terms in Indian languages" className="relative h-[180px] overflow-hidden py-6">
      <div className="absolute inset-x-[-5%] top-[28px] -rotate-[2.5deg] bg-dusk py-3.5 font-mono text-[14px] text-oat shadow-[0_18px_40px_-20px_rgba(35,49,64,0.8)]">
        <Row items={ROW_B} className="animate-marquee-rev" dark />
      </div>
      <div className="absolute inset-x-[-5%] top-[78px] rotate-[1.5deg] bg-tomato py-4 font-serif text-[22px] text-white shadow-[0_18px_40px_-20px_rgba(224,64,40,0.8)]">
        <Row items={ROW_A} className="animate-marquee" />
      </div>
    </section>
  );
}
