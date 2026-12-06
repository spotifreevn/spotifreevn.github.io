/** Cover for a Giai điệu chung: two overlapping circles on a warm gradient, with initials when big. */
export function BlendCover({ names = [], big = false, className = '' }: { names?: string[]; big?: boolean; className?: string }) {
  const initial = (n?: string) => (n?.trim()[0] ?? '').toUpperCase()
  return (
    <div className={`relative overflow-hidden bg-[linear-gradient(135deg,#5b2be0,#b43bd6_55%,#ff7a8a)] ${className}`} aria-hidden>
      <span
        className={`absolute top-[16%] left-[8%] flex h-[48%] w-[48%] items-center justify-center pr-[8%] rounded-full bg-white/80 font-black text-[#3a1a7a] ${
          big ? 'text-5xl' : 'text-[0px]'
        }`}
      >
        {initial(names[0])}
      </span>
      <span
        className={`absolute right-[8%] bottom-[16%] flex h-[48%] w-[48%] items-center justify-center pl-[8%] rounded-full bg-black/35 font-black text-white ring-0 backdrop-blur-sm ${
          big ? 'text-5xl' : 'text-[0px]'
        }`}
      >
        {names[1] ? initial(names[1]) : big ? '+' : ''}
      </span>
    </div>
  )
}
