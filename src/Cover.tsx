export function Cover({id}:{id:string}) {
  return <svg viewBox="0 0 340 174" aria-hidden="true" className="jacket">
    {id==='nw-message-beyond-tomorrow' ? <>
      <path fill="#223951" d="M0 0h340v174H0z"/>
      <circle cx="237" cy="74" r="54" fill="#f5cf92"/>
      <path fill="#233952" d="M224 17a50 50 0 1 0 48 85A53 53 0 0 1 224 17Z"/>
      {Array.from({length:48},(_,i)=><circle key={i} fill="#fffadd" cx={(i*101+8)%340} cy={(i*i*13+17)%119} r={i%4===0?1.3:.65}/>)}
      <g fill="none" stroke="#7eabb8">
        <ellipse cx="170" cy="82" rx="154" ry="22" transform="rotate(-18 170 82)"/>
        <path d="M40 38q149-56 233 72M139 30l52 91" strokeDasharray="3 5"/>
      </g>
      <path fill="#4b7589" d="M0 128l72-24 94 44 80-37 94 33v30H0Z"/>
      <path fill="#102638" d="M0 109l107 32 86 4 147-32v61H0Z"/>
      <g fill="#f7ead2"><path d="M101 110a41 41 0 0 1 82 0ZM96 112h92v5H96Zm9 7h75v26h-75Z"/>
        <path fill="#294961" d="M132 66h10v46h-10Zm8 14 43-28 7 10-50 25Zm-24 47h9v11h-9zm34 0h18v18h-18Z"/></g>
    </> : id==='nw-the-relay' ? <>
      <path fill="#e9c487" d="M0 0h340v174H0z"/>
      <circle cx="83" cy="71" r="43" fill="#fff0c2"/>
      <path fill="#ba664a" d="M0 70q56 8 117 54l127-65 96 21v94H0Z"/>
      <path fill="#73433e" d="M0 114l67-13 132 23 141-52v102H0Z"/>
      <path fill="#342d36" d="M0 130q100 28 340-12v56H0Z"/>
      <path d="M0 162Q210 140 340 146" stroke="#edc598" strokeWidth="2" fill="none"/>
      <g fill="#312b34">
        <path d="M80 138V63h4v75Zm-8-66h20v3H72Zm-9 66V84h3v54Zm-5-48h14v2H58Zm195 39V18h6v111Zm-12-98h30v4h-30Zm3 8h24v3h-24Z"/>
        <path d="M162 136V96h55v40Zm-30 0v-22l13-14h15v36Z"/>
        <path fill="#ffdf99" d="M140 114l8-10h8v10Zm32-11h35v20h-35Z"/>
        <path stroke="#deb375" strokeWidth="2" d="M157 135a8 8 0 1 0-16 0 8 8 0 1 0 16 0Zm49 0a8 8 0 1 0-16 0 8 8 0 1 0 16 0Z"/>
      </g>
      <path fill="none" stroke="#342d36" d="M0 74q40 31 65 17l17-18Q159 85 256 32q35 6 84-25M82 76q77 27 174-36l84-14"/>
    </> : <>
      <path fill="#45766f" d="M0 0h340v174H0z"/>
      <circle cx="170" cy="87" r="69" fill="#254e4b" stroke="#dbbd7b" strokeWidth="2"/>
      <circle cx="170" cy="87" r="60" fill="none" stroke="#ddc892" strokeDasharray="1 5.28" strokeWidth="5"/>
      <path fill="none" stroke="#d7be8b" d="M0 16h100l-16 17H0m340-17H240l16 17h84M0 156h100l-16-17H0m340 17H240l16-17h84M24 50v72m292-72v72"/>
      <g transform="rotate(-15 170 87)">
        <circle cx="170" cy="116" r="10" fill="#e1b264"/>
        <circle cx="170" cy="51" r="6" fill="none" stroke="#e1b264" strokeWidth="4"/>
        <path fill="#eed099" d="M134 109q11-6 11-30a25 25 0 0 1 50 0q0 24 11 30v4h-72Z"/>
        <path fill="#c28b46" d="M172 54q19 7 15 30l5 20h-53l-5 6h72q-10-7-11-31-1-23-23-25"/>
      </g>
      <path fill="#f9e9b6" d="m66 75 4 10 10 4-10 4-4 10-4-10-10-4 10-4Zm210-10 4 10 10 4-10 4-4 10-4-10-10-4 10-4Z"/>
    </>}
  </svg>;
}
