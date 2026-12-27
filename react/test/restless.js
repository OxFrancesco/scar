// Scenes that ../test/run.sh draws. Each fills the frame with white when all is well.
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {AbsoluteFill, Composition, continueRender, delayRender, Img, registerRoot, staticFile, useCurrentFrame} from 'remotion';
import {Lottie} from '@remotion/lottie';

const h = React.createElement, Fill = ({ok}) => h(AbsoluteFill, {style: {backgroundColor: ok ? 'white' : 'black'}});
const Every = () => { const [n, set] = useState(0); useEffect(() => { const i = setInterval(() => set((x) => x + 1), 100); return () => clearInterval(i); }, []); return h(Fill, {ok: n < 20}); };
const Loop = () => { const [n, set] = useState(0); useEffect(() => { let i; const go = () => { set((x) => x + 1); i = requestAnimationFrame(go); }; go(); return () => cancelAnimationFrame(i); }, []); return h(Fill, {ok: n < 100}); };
// An interval that goes on while something else is waited for.
const Late = () => { const [ok, set] = useState(false), [id] = useState(() => delayRender('late')); useEffect(() => { const i = setInterval(() => {}, 10); setTimeout(() => { set(true); continueRender(id); }, 3000); return () => clearInterval(i); }, []); return h(Fill, {ok}); };
const Never = () => { useState(() => delayRender('never')); useEffect(() => { const i = setInterval(() => {}, 1000); return () => clearInterval(i); }, []); return null; };
const art = {v: '5.9.0', fr: 30, ip: 0, op: 30, w: 64, h: 64, assets: [{id: 'i', w: 64, h: 64, u: 'images/', p: 'white square.svg.png', e: 0}], layers: [{ty: 2, ind: 1, refId: 'i', ip: 0, op: 30, st: 0, ks: {}}]};
const Art = () => h(Lottie, {animationData: art, assetsPath: staticFile('art/')});
const Card = () => h(Img, {src: staticFile('cards/card.svg'), style: {width: 64, height: 64}});
const Moving = () => { useCurrentFrame(); return h(AbsoluteFill, {style: {backgroundImage: `url(${staticFile('cards/moving.svg')})`}}); };
// Jumps through a clip to pictures just before its keyframes, 60 and 120, and draws them on a canvas. `AllKeys` has the same pictures, each a keyframe.
const Jumps = ({file}) => {
  const f = useCurrentFrame(), v = useRef(null), c = useRef(null);
  useLayoutEffect(() => { v.current.currentTime = [119, 10, 59, 118, 60, 119, 121, 58][f % 8] / 30; const x = c.current.getContext('2d'); x.clearRect(0, 0, 64, 64); x.drawImage(v.current, 0, 0, 64, 64); }, [f]);
  return h(AbsoluteFill, null, h('video', {ref: v, src: staticFile(file), width: 64, height: 36, style: {display: 'none'}}), h('canvas', {ref: c, width: 64, height: 64}));
};
const Near = () => h(Jumps, {file: 'near.mp4'}), AllKeys = () => h(Jumps, {file: 'keys.mp4'});
registerRoot(() => Object.entries({Every, Loop, Late, Never, Art, Card, Moving, Near, AllKeys}).map(([id, component]) => h(Composition, {key: id, id, component, width: 64, height: 64, fps: 30, durationInFrames: 60})));
