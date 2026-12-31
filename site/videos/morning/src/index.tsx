// Six seconds of a sunrise behind a glass clock, written for Remotion. The page shows it rendered by Remotion and by Scar.
import React from 'react';
import {AbsoluteFill, Composition, continueRender, delayRender, Easing, interpolate, interpolateColors, random, registerRoot, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';

const W = 1600, H = 1000, LAST = 180;
const wait = delayRender('font'), inter = new FontFace('Inter', `url(${staticFile('inter.ttf')})`, {weight: '600'});
inter.load().then(() => { document.fonts.add(inter); continueRender(wait); });

/** A range of hills from edge to edge. */
const hills = (y: number, high: number, long: number, seed: number) =>
  `M0 ${H}` + Array.from({length: 81}, (_, i) => `L${i * 20} ${(y - high * (Math.sin(i / long + seed) + 0.5 * Math.sin((i / long) * 2.3 + seed * 2))).toFixed(2)}`).join('') + `L${W} ${H}Z`;

const Digit: React.FC<{value: number; delay: number}> = ({value, delay}) => {
  const frame = useCurrentFrame(), {fps} = useVideoConfig();
  const up = spring({frame, fps, delay, config: {damping: 15, stiffness: 120}});
  return <span style={{display: 'inline-block', width: 150, textAlign: 'center', opacity: up, transform: `translateY(${(1 - up) * 90}px)`}}>{value}</span>;
};

const Morning: React.FC = () => {
  const frame = useCurrentFrame(), {fps} = useVideoConfig();
  const day = interpolate(frame, [0, LAST], [0, 1], {easing: Easing.inOut(Easing.quad)});
  const sun = 760 - 470 * day, open = spring({frame, fps, config: {damping: 200}});
  const minute = Math.min(59, 18 + Math.floor(frame / 9));
  const digits = [0, 6, Math.floor(minute / 10), minute % 10];
  return (
    <AbsoluteFill style={{fontFamily: 'Inter', background: `linear-gradient(${interpolateColors(day, [0, 1], ['#15193f', '#5f9fe6'])}, ${interpolateColors(day, [0, 0.45, 1], ['#59397d', '#f08a6b', '#ffe2b8'])} 78%)`}}>
      {Array.from({length: 90}, (_, i) => (
        <div key={i} style={{position: 'absolute', left: random(`x${i}`) * W, top: random(`y${i}`) * 560, width: 3, height: 3, borderRadius: 3, background: '#fff', opacity: Math.max(0, 0.9 - day * 2.4) * (0.5 + 0.5 * Math.sin(frame / 9 + i))}} />
      ))}
      <div style={{position: 'absolute', left: 1010, top: sun - 330, width: 660, height: 660, borderRadius: 330, background: '#ffb35c', opacity: 0.55, filter: 'blur(90px)'}} />
      <div style={{position: 'absolute', left: 1230, top: sun - 110, width: 220, height: 220, borderRadius: 110, background: 'radial-gradient(circle at 40% 35%, #fff6d8, #ffc861)'}} />
      <svg width={W} height={H} style={{position: 'absolute'}}>
        <path d={hills(690, 60, 9, 1 + frame / 900)} fill={interpolateColors(day, [0, 1], ['#3a2f6b', '#8fa7d8'])} />
        <path d={hills(790, 70, 12, 4 + frame / 500)} fill={interpolateColors(day, [0, 1], ['#272456', '#4f7fc2'])} />
        <path d={hills(900, 50, 15, 2 + frame / 300)} fill={interpolateColors(day, [0, 1], ['#151638', '#1f4f8f'])} />
      </svg>
      <div style={{position: 'absolute', left: 150, top: 300, width: 860, height: 400, borderRadius: 56, display: 'grid', placeItems: 'center', color: '#fff', background: 'rgb(255 255 255 / .16)', backdropFilter: 'blur(26px)', border: '2px solid rgb(255 255 255 / .35)', boxShadow: '0 40px 90px rgb(10 12 50 / .35)', opacity: open, transform: `translateY(${(1 - open) * 60}px)`}}>
        <div style={{display: 'flex', fontSize: 250, fontWeight: 600, letterSpacing: '-0.04em', lineHeight: 1}}>
          <Digit value={digits[0]} delay={6} /><Digit value={digits[1]} delay={9} />
          <span style={{opacity: 0.55 + 0.45 * Math.cos((frame / fps) * Math.PI * 2), width: 70, textAlign: 'center'}}>:</span>
          <Digit value={digits[2]} delay={12} /><Digit value={digits[3]} delay={15} />
        </div>
      </div>
      <svg width={W} height={H} style={{position: 'absolute'}}>
        {[0, 1, 2].map((i) => {
          const x = 1060 + i * 90 + frame * (1.1 - i * 0.2), y = 330 + i * 52, flap = 16 * Math.sin(frame / 4 + i * 1.7);
          return <path key={i} d={`M${x - 34} ${y - flap}Q${x - 12} ${y - 14} ${x} ${y}Q${x + 12} ${y - 14} ${x + 34} ${y - flap}`} fill="none" stroke="#1b1c44" strokeWidth={5} strokeLinecap="round" />;
        })}
      </svg>
    </AbsoluteFill>
  );
};

registerRoot(() => <Composition id="Morning" component={Morning} width={W} height={H} fps={30} durationInFrames={LAST} />);
