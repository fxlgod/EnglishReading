import { memo, useId } from 'react';

// A small woodcut assembled from the same silhouettes in each edition.
export const Landscape = memo(function Landscape() {
  const id=useId();
  const pine='#'+id+'pine';
  return <svg className="landscape" viewBox="0 0 820 330" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
    <defs>
      <path id={id+'pine'} d="M0 0-2 11-1 10-5 19-2 18-7 27-3 25-9 35-6 34-11 41-4 39-13 52-7 49-16 62-8 59-18 70-12 69-21 81-12 79-24 91-2 87-1 100H2L2 88 22 92 14 82 18 82 10 71 17 73 8 59 14 63 7 51 12 54 5 40 11 42 4 31 7 32 3 23 6 25 2 15 4 17Z"/>
      <path id={id+'bird'} d="M0 0q8 0 12 5Q17-3 26-4Q18-1 12 9 7 2 0 0"/>
      <g id={id+'grove'}>
        {Array.from({length:36},(_,i)=><use key={i} href={pine} transform={`translate(${i*5} 2) scale(${.11+(i*13%21)/90}) translate(0 -100)`}/>)}
      </g>
      <linearGradient id={id+'mist'}><stop offset=".035" stopColor="white" stopOpacity="0"/><stop offset=".4" stopColor="white"/></linearGradient>
      <mask id={id+'fade'}><path fill={`url(#${id}mist)`} d="M0 0h820v330H0z"/></mask>
    </defs>
    <g mask={`url(#${id}fade)`}>
      <circle cx="495" cy="94" r="45" fill="var(--sun)" />
      <circle className="eclipse" cx="477" cy="80" r="41" fill="var(--sky)"/>
      <path fill="var(--glow)" opacity=".8" d="M304 102q52-1 78-6l31 2 60 5ZM502 115l70-7 19 2 49-1 53 5ZM631 49l55-4 14 2 45 2Z"/>
      <path fill="var(--haze)" d="M0 156l99-16 36-10 60 18 44-18 23-3 61-27 24 6 14-3 45 23 36 6 25 13 19-5 65-36 19-5 67-42 20 9 26 22 34-17 46 25 57 2v158H0Z"/>
      <path fill="var(--glow)" opacity=".7" d="M550 105l20-6 67-42 20 9 26 22-27-14-4 3-15-12-15 20 1-11-33 23 8-11ZM270 125l53-25 24 6 14-3 29 17-30-11-14 2-18-6-13 12-3-6Z"/>
      <path fill="var(--ridge)" d="M0 132l98 3 67-21 42 12 40 21 63 6 45 17 60-21 42 8 17 7 53-12 32-16 29-4 47-18 51-13 42-26 36 10 56-22v177H0Z"/>
      <path fill="var(--lake)" d="M0 190h820v140H0z"/>
      <path fill="var(--ridge)" opacity=".42" d="M0 190h742l-97 8-69 1-50 5-63-5-55 22-44-10-28 6-80-11Z"/>
      <path fill="var(--hill)" d="M0 119q97-15 209 22l71 21 51 6 53 19 42 6H0ZM820 66l-103 50-42 6-59 28-52 10-58 24-45 7h359Z"/>
      <path fill="var(--forest)" d="M820 106 694 157l-53 22-37 8-55 14h271ZM21 142l136 21 77 23 52 8 54 5 13 5H21Z"/>
      <g fill="var(--forest)">
        <use href={'#'+id+'grove'} transform="translate(595 197) rotate(-20) scale(1.45 1)"/>
        <use href={'#'+id+'grove'} transform="translate(543 205) rotate(-11) scale(.8 .5)"/>
        <use href={'#'+id+'grove'} transform="translate(125 162) rotate(12) scale(1 .67)"/>
      </g>
      <g fill="var(--glow)">
        <path d="M437 199h93l-65 2Zm34 6h45l-16 2Zm-34 22 77-2-14 3Zm29 11 86-3-26 3Zm-24 9 45-4 30 3Zm-146-38h113l-60 2Zm73 43 59-2-10 2Zm110 8 89-3-55 4ZM223 225l87-3 10 3Zm367-10 81-3-9 3ZM299 283l120-2-16 2Z"/>
        {Array.from({length:22},(_,i)=><rect key={i} x={477+(i*43%73)-21} y={204+i*4.3} width={9+i*7%36} height={i%3===0?1.7:.8}/>)}
      </g>
      <g fill="var(--near)">
        <use className="flock" href={'#'+id+'bird'} transform="translate(329 67) rotate(-7) scale(.82)"/>
        <use className="flock" href={'#'+id+'bird'} transform="translate(362 47) rotate(11) scale(1.1)"/>
        <use className="flock" href={'#'+id+'bird'} transform="translate(398 68) scale(.57)"/>
        <path d="M384 246h61l-11 8h-41ZM414 170h1.7v77H414Z"/>
        <path fill="var(--sail)" d="M411 175q-5 35-29 66l29-3ZM419 194l21 47-21-3Z"/>
        <path fill="var(--sun)" d="M414 172l-17 4 17 3Z"/>
        <path opacity=".48" d="M386 257h58l-43 2Zm10 5h36l-12 2Zm11 6h17l-13 2Z"/>
        <path d="M820 146l-90 45-62 20-57 18-50 9 259 8Z"/>
        <use href={'#'+id+'grove'} transform="translate(612 233) rotate(-15) scale(1.3 1.1)"/>
        <use href={pine} transform="translate(695 130) scale(.88 1.02)"/>
        <use href={pine} transform="translate(730 90) scale(1.05 1.34)"/>
        <use href={pine} transform="translate(757 122) scale(.79 1)"/>
        <use href={pine} transform="translate(799 45) scale(1.4 1.74)"/>
      </g>
      <path fill="var(--hill)" d="M0 233q132 9 189 34l126 26 38 14 49 9 54 14H0Z"/>
      <g fill="var(--near)">
        <path d="M820 208l-63 24-47 23-62 15-51 23-45 14-43 4-60 19h371ZM0 234l142 39 68 26 141 31H0Z"/>
        <use href={'#'+id+'grove'} transform="translate(570 314) rotate(-19) scale(1.7 1.3)"/>
        <use href={'#'+id+'grove'} transform="translate(93 257) rotate(19) scale(1.16 1.1)"/>
        <use href={pine} transform="translate(216 229) scale(.96)"/>
        <use href={pine} transform="translate(189 194) scale(1.23)"/>
        <use href={pine} transform="translate(254 265) scale(.69)"/>
      </g>
    </g>
  </svg>;
});
