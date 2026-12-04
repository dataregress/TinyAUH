"use client";

import { useEffect, useRef } from "react";
import airport from "@/data/airport.json";
import type { LiveAircraft } from "@/lib/aircraft";
import {
  distanceToRing,
  fitCamera,
  lerpAngle,
  pointInRing,
  screenToWorld,
  worldToScreen,
  zoomAt,
  type Camera,
} from "@/lib/geo";
import type { Lighting } from "@/lib/lighting";
import type { Favored } from "@/lib/runways";
import { snapGround } from "@/lib/snap";
import { drawAircraft, drawLabel, drawPrediction } from "@/components/map/draw-aircraft";
import { drawField } from "@/components/map/draw-field";

type Fix = {
  t: number;
  x: number;
  y: number;
  heading: number;
  gs: number;
  onGround: boolean;
};

type Track = { fixes: Fix[] };

export type FollowState = {
  hex: string | null;
  paused: boolean;
};

type Egg = {
  id: string;
  title: string;
  body: string;
  shape: string;
  x?: number;
  y?: number;
  r?: number;
  points?: number[][];
};

const WINDSOCK = {
  id: "windsock",
  title: "Windsock",
  body: "It points downwind. The shamal comes off the northwest, which is why runway 31 is the usual direction. Nothing here is a tower instruction.",
};

export function AirportMap({
  aircraft,
  fetchedAt,
  font,
  lighting,
  favored,
  closedRef,
  windDir,
  selectedHex,
  flyToken,
  zoomToken,
  tv,
  resumeToken,
  onSelect,
  onFollow,
  onEgg,
}: {
  aircraft: LiveAircraft[];
  fetchedAt: number;
  font: string;
  lighting: Lighting;
  favored: Favored;
  closedRef: string | null;
  windDir: number | null;
  selectedHex: string | null;
  flyToken: number;
  zoomToken: { kind: "in" | "out" | "fit"; n: number } | null;
  tv: boolean;
  resumeToken: number;
  onSelect: (hex: string | null) => void;
  onFollow: (state: FollowState) => void;
  onEgg: (egg: { id: string; title: string; body: string }) => void;
}) {
  const staticRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef({
    aircraft,
    fetchedAt,
    font,
    lighting,
    favored,
    closedRef,
    windDir,
    selectedHex,
    flyToken,
    zoomToken,
    tv,
    resumeToken,
    onSelect,
    onFollow,
    onEgg,
  });
  useEffect(() => {
    propsRef.current = {
      aircraft,
      fetchedAt,
      font,
      lighting,
      favored,
      closedRef,
      windDir,
      selectedHex,
      flyToken,
      zoomToken,
      tv,
      resumeToken,
      onSelect,
      onFollow,
      onEgg,
    };
  });

  const camRef = useRef<Camera>({ cx: 0, cy: 0, mpp: 8 });
  const sizeRef = useRef({ w: 1, h: 1, dpr: 1 });
  const tracksRef = useRef(new Map<string, Track>());
  const posesRef = useRef(
    new Map<string, { sx: number; sy: number; span: number; x: number; y: number }>(),
  );
  const hoverRef = useRef<string | null>(null);
  const sockRef = useRef({ x: 0, y: 0 });
  const readyRef = useRef(false);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const staticCanvas = staticRef.current;
    const liveCanvas = liveRef.current;
    const wrap = wrapRef.current;
    if (!staticCanvas || !liveCanvas || !wrap) return;
    const staticCtx = staticCanvas.getContext("2d");
    const liveCtx = liveCanvas.getContext("2d");
    if (!staticCtx || !liveCtx) return;

    const state = {
      drag: null as { x: number; y: number; cx: number; cy: number; moved: boolean } | null,
      pointers: new Map<number, { x: number; y: number }>(),
      pinch: null as { dist: number; mpp: number } | null,
      seenFetch: 0,
      flySeen: -1,
      flyUntil: 0,
      zoomSeen: -1,
      resumeSeen: -1,
      followHex: null as string | null,
      followUntil: 0,
      paused: false,
      report: "",
      staticKey: "",
      cursor: "",
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = { w: rect.width, h: rect.height, dpr };
      for (const canvas of [staticCanvas, liveCanvas]) {
        canvas.width = Math.max(1, Math.floor(rect.width * dpr));
        canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      }
      if (!readyRef.current && rect.width > 0) {
        camRef.current = fitCamera(airport.bounds, rect.width, rect.height);
        readyRef.current = true;
      }
      state.staticKey = "";
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const localPoint = (event: PointerEvent) => {
      const rect = liveCanvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const onPointerDown = (event: PointerEvent) => {
      liveCanvas.setPointerCapture(event.pointerId);
      const point = localPoint(event);
      state.pointers.set(event.pointerId, point);
      if (state.pointers.size === 1) {
        state.drag = {
          x: point.x,
          y: point.y,
          cx: camRef.current.cx,
          cy: camRef.current.cy,
          moved: false,
        };
      }
      if (state.pointers.size === 2) {
        const [a, b] = [...state.pointers.values()];
        state.pinch = {
          dist: Math.hypot(a.x - b.x, a.y - b.y),
          mpp: camRef.current.mpp,
        };
        state.drag = null;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const point = localPoint(event);
      if (state.pointers.has(event.pointerId)) state.pointers.set(event.pointerId, point);
      const { w, h } = sizeRef.current;
      if (state.pointers.size === 2 && state.pinch) {
        const [a, b] = [...state.pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        zoomAt(camRef.current, w, h, midX, midY, state.pinch.mpp * (state.pinch.dist / dist));
        pauseFollow(state);
        return;
      }
      if (state.drag && state.pointers.size === 1) {
        const dx = point.x - state.drag.x;
        const dy = point.y - state.drag.y;
        if (Math.hypot(dx, dy) > 4) state.drag.moved = true;
        camRef.current.cx = state.drag.cx - dx * camRef.current.mpp;
        camRef.current.cy = state.drag.cy + dy * camRef.current.mpp;
        if (state.drag.moved) pauseFollow(state);
        return;
      }
      hoverRef.current = pick(point.x, point.y);
      const next = hoverRef.current ? "pointer" : "grab";
      if (state.cursor !== next) {
        state.cursor = next;
        liveCanvas.style.cursor = next;
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const point = localPoint(event);
      const wasClick = state.drag && !state.drag.moved && state.pointers.size <= 1;
      state.pointers.delete(event.pointerId);
      if (state.pointers.size < 2) state.pinch = null;
      state.drag = null;
      if (wasClick) handleClick(point.x, point.y);
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = liveCanvas.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const { w, h } = sizeRef.current;
      const factor = event.deltaY > 0 ? 1.08 : 0.92;
      zoomAt(camRef.current, w, h, sx, sy, camRef.current.mpp * factor);
      pauseFollow(state);
    };

    const pick = (sx: number, sy: number) => {
      let best: { hex: string; d: number } | null = null;
      for (const [hex, pose] of posesRef.current) {
        const d = Math.hypot(sx - pose.sx, sy - pose.sy);
        const limit = Math.max(18, pose.span * 0.62);
        if (d <= limit && (!best || d < best.d)) best = { hex, d };
      }
      return best?.hex ?? null;
    };

    function pauseFollow(current: typeof state) {
      if (!propsRef.current.tv || current.paused) return;
      current.paused = true;
    }

    function handleClick(sx: number, sy: number) {
      const hex = pick(sx, sy);
      if (hex) {
        propsRef.current.onSelect(hex);
        return;
      }
      const { w, h } = sizeRef.current;
      const [x, y] = screenToWorld(camRef.current, w, h, sx, sy);
      const sock = sockRef.current;
      const slop = Math.min(16 * camRef.current.mpp, 90);
      if (Math.hypot(x - sock.x, y - sock.y) <= Math.max(42, slop)) {
        propsRef.current.onEgg(WINDSOCK);
        propsRef.current.onSelect(null);
        return;
      }
      const eggs = [...(airport.eggs as Egg[])].sort((a, b) => eggArea(a) - eggArea(b));
      for (const egg of eggs) {
        if (egg.shape === "circle" && egg.x != null && egg.y != null && egg.r != null) {
          if (Math.hypot(x - egg.x, y - egg.y) <= Math.max(egg.r, slop)) {
            propsRef.current.onEgg(egg);
            propsRef.current.onSelect(null);
            return;
          }
        } else if (egg.points && egg.points.length > 3) {
          const ring = egg.points as [number, number][];
          const inside = pointInRing(x, y, ring);
          const near = distanceToRing(x, y, ring) <= slop;
          if (inside || near) {
            propsRef.current.onEgg(egg);
            propsRef.current.onSelect(null);
            return;
          }
        }
      }
      propsRef.current.onSelect(null);
    }

    liveCanvas.addEventListener("pointerdown", onPointerDown);
    liveCanvas.addEventListener("pointermove", onPointerMove);
    liveCanvas.addEventListener("pointerup", onPointerUp);
    liveCanvas.addEventListener("pointercancel", onPointerUp);
    liveCanvas.addEventListener("wheel", onWheel, { passive: false });

    let frame = 0;
    const loop = (now: number) => {
      const props = propsRef.current;
      const { w, h, dpr } = sizeRef.current;
      ingest(tracksRef.current, props.aircraft, props.fetchedAt, state);

      if (props.zoomToken && props.zoomToken.n !== state.zoomSeen) {
        state.zoomSeen = props.zoomToken.n;
        if (props.zoomToken.kind === "fit") {
          camRef.current = fitCamera(airport.bounds, w, h);
        } else {
          const factor = props.zoomToken.kind === "in" ? 0.8 : 1.25;
          zoomAt(camRef.current, w, h, w / 2, h / 2, camRef.current.mpp * factor);
        }
      }
      if (props.resumeToken !== state.resumeSeen) {
        state.resumeSeen = props.resumeToken;
        state.paused = false;
        state.followUntil = 0;
      }
      if (!props.tv) {
        state.paused = false;
        state.followHex = null;
      }
      if (props.flyToken !== state.flySeen && props.selectedHex) {
        state.flySeen = props.flyToken;
        state.flyUntil = now + (reduced ? 0 : 1300);
        state.paused = true;
      }

      const poses = new Map<string, { x: number; y: number; heading: number; plane: LiveAircraft }>();
      for (const plane of props.aircraft) {
        const pose = poseAt(tracksRef.current.get(plane.hex), now);
        if (pose) poses.set(plane.hex, { ...pose, plane });
      }

      let followPlane: LiveAircraft | null = null;
      if (props.tv && !state.paused) {
        if (!state.followHex || now > state.followUntil || !poses.has(state.followHex)) {
          const next = chooseFollow(props.aircraft, state.followHex);
          state.followHex = next;
          state.followUntil = now + 42_000;
        }
        followPlane = props.aircraft.find((plane) => plane.hex === state.followHex) ?? null;
      }
      const flyPlane =
        now < state.flyUntil && props.selectedHex
          ? props.aircraft.find((plane) => plane.hex === props.selectedHex) ?? null
          : null;
      const focus = flyPlane ?? followPlane;
      if (focus) {
        const pose = poses.get(focus.hex);
        if (pose) {
          const snap = reduced || (now >= state.flyUntil && !followPlane);
          easeCamera(camRef.current, focus, pose, snap ? 1 : 0.07);
        }
      }

      const report = `${props.tv ? state.followHex ?? "" : ""}|${state.paused}`;
      if (report !== state.report) {
        state.report = report;
        props.onFollow({
          hex: props.tv ? state.followHex : null,
          paused: props.tv && state.paused,
        });
      }

      sockRef.current = windsockPoint(props.favored);
      const key = [
        camRef.current.cx.toFixed(2),
        camRef.current.cy.toFixed(2),
        camRef.current.mpp.toFixed(4),
        props.lighting,
        props.closedRef ?? "",
        props.favored,
        Math.round(w),
        Math.round(h),
      ].join("|");
      if (key !== state.staticKey) {
        state.staticKey = key;
        staticCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawField({
          ctx: staticCtx,
          cam: camRef.current,
          width: w,
          height: h,
          lighting: props.lighting,
          closedRef: props.closedRef,
          favored: props.favored,
          font: props.font,
        });
      }

      liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      liveCtx.clearRect(0, 0, w, h);
      const night = props.lighting === "night";
      const drawn: {
        plane: LiveAircraft;
        lx: number;
        ly: number;
        label: string;
        selected: boolean;
        hovered: boolean;
        span: number;
      }[] = [];
      const screenPoses = new Map<string, { sx: number; sy: number; span: number; x: number; y: number }>();
      for (const item of poses.values()) {
        if (item.plane.gsKt >= 4 && !item.plane.onGround) {
          drawPrediction(liveCtx, item.plane, item, camRef.current, w, h, night);
        } else if (item.plane.onGround && item.plane.gsKt >= 4) {
          drawPrediction(liveCtx, item.plane, item, camRef.current, w, h, night);
        }
        const mark = drawAircraft({
          ctx: liveCtx,
          plane: item.plane,
          pose: item,
          cam: camRef.current,
          width: w,
          height: h,
          selected: item.plane.hex === props.selectedHex,
          hovered: item.plane.hex === hoverRef.current,
          night,
          time: now,
        });
        if (!mark) continue;
        screenPoses.set(item.plane.hex, {
          sx: mark.sx,
          sy: mark.sy,
          span: mark.span,
          x: item.x,
          y: item.y,
        });
        drawn.push({
          plane: item.plane,
          lx: mark.lx,
          ly: mark.ly,
          label: mark.label,
          selected: item.plane.hex === props.selectedHex,
          hovered: item.plane.hex === hoverRef.current,
          span: mark.span,
        });
      }
      posesRef.current = screenPoses;
      drawn.sort((a, b) => Number(b.selected) - Number(a.selected) || Number(b.hovered) - Number(a.hovered));
      const boxes: { x: number; y: number; w: number; h: number }[] = [];
      for (const item of drawn) {
        const wanted =
          item.selected ||
          item.hovered ||
          item.span >= 22 ||
          (camRef.current.mpp < 8 && item.plane.distanceNm < 6);
        if (!wanted || !item.label) continue;
        const widthGuess = item.label.length * 7.2 + 8;
        const box = { x: item.lx - widthGuess / 2, y: item.ly - 8, w: widthGuess, h: 16 };
        if (!item.selected && boxes.some((other) => overlaps(box, other))) continue;
        const measured = drawLabel(liveCtx, item.label, item.lx, item.ly, props.font, night);
        boxes.push({ x: item.lx - measured / 2, y: item.ly - 8, w: measured, h: 16 });
      }

      drawWindsock(liveCtx, camRef.current, w, h, sockRef.current, props.windDir, props.lighting, now, reduced);
      drawScale(liveCtx, camRef.current, w, h, props.lighting, props.font);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      liveCanvas.removeEventListener("pointerdown", onPointerDown);
      liveCanvas.removeEventListener("pointermove", onPointerMove);
      liveCanvas.removeEventListener("pointerup", onPointerUp);
      liveCanvas.removeEventListener("pointercancel", onPointerUp);
      liveCanvas.removeEventListener("wheel", onWheel);
    };
  }, []);

  return (
    <div ref={wrapRef} className="absolute inset-0 touch-none">
      <canvas ref={staticRef} className="absolute inset-0 h-full w-full" aria-hidden />
      <canvas
        ref={liveRef}
        className="absolute inset-0 h-full w-full"
        role="img"
        aria-label="Live model of Zayed International Airport"
      />
    </div>
  );
}

function ingest(
  tracks: Map<string, Track>,
  aircraft: LiveAircraft[],
  fetchedAt: number,
  state: { seenFetch: number },
) {
  if (!fetchedAt || fetchedAt === state.seenFetch) {
    // still publish screen poses below; ingest once per payload
  } else {
    state.seenFetch = fetchedAt;
    const seen = new Set<string>();
    for (const plane of aircraft) {
      seen.add(plane.hex);
      const snapped = plane.onGround
        ? snapGround(plane.x, plane.y, plane.heading, plane.gsKt)
        : { x: plane.x, y: plane.y };
      const track = tracks.get(plane.hex) ?? { fixes: [] };
      const fix: Fix = {
        t: fetchedAt,
        x: snapped.x,
        y: snapped.y,
        heading: plane.heading,
        gs: plane.gsKt,
        onGround: plane.onGround,
      };
      if (!track.fixes.some((item) => item.t === fetchedAt)) track.fixes.push(fix);
      track.fixes = track.fixes.filter((item) => fetchedAt - item.t < 90_000).slice(-14);
      tracks.set(plane.hex, track);
    }
    for (const hex of tracks.keys()) {
      if (!seen.has(hex)) tracks.delete(hex);
    }
  }
}

function poseAt(track: Track | undefined, now: number) {
  if (!track || track.fixes.length === 0) return null;
  const fixes = track.fixes;
  const t = now - 4500;
  const first = fixes[0];
  const last = fixes[fixes.length - 1];
  if (t <= first.t) return { x: first.x, y: first.y, heading: first.heading };
  if (t >= last.t) {
    const cap = last.onGround ? 3 : 8;
    const extra = last.onGround && last.gs < 3 ? 0 : Math.min(cap, (t - last.t) / 1000);
    const speed = last.gs * 0.514444;
    const h = (last.heading * Math.PI) / 180;
    return {
      x: last.x + Math.sin(h) * speed * extra,
      y: last.y + Math.cos(h) * speed * extra,
      heading: last.heading,
    };
  }
  let index = 1;
  while (index < fixes.length && fixes[index].t < t) index += 1;
  const b = fixes[Math.min(index, fixes.length - 1)];
  const a = fixes[Math.max(0, index - 1)];
  const span = b.t - a.t;
  const u = span > 0 ? (t - a.t) / span : 1;
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    heading: lerpAngle(a.heading, b.heading, u),
  };
}

function chooseFollow(aircraft: LiveAircraft[], previous: string | null) {
  let best: LiveAircraft | null = null;
  let bestScore = 0;
  for (const plane of aircraft) {
    let score = 0;
    if (plane.emergency) score += 500;
    if (!plane.onGround && (plane.altitudeFt ?? 0) < 6000 && plane.distanceNm < 18 && (plane.vertRateFpm ?? 0) < -80) {
      score += 220 - plane.distanceNm;
    } else if (!plane.onGround && (plane.altitudeFt ?? 0) < 10_000 && plane.distanceNm < 22 && (plane.vertRateFpm ?? 0) > 80) {
      score += 160 - plane.distanceNm;
    } else if (plane.onGround && plane.gsKt > 8 && plane.distanceNm < 4) {
      score += 90 + plane.gsKt;
    } else if (plane.onGround && plane.distanceNm < 3) {
      score += 24;
    }
    if (plane.hex === previous) score -= 30;
    if (score > bestScore) {
      bestScore = score;
      best = plane;
    }
  }
  return best?.hex ?? previous;
}

function easeCamera(
  cam: Camera,
  plane: LiveAircraft,
  pose: { x: number; y: number; heading: number },
  factor: number,
) {
  const ahead = plane.onGround ? 280 : (plane.altitudeFt ?? 0) > 8000 ? 0 : 700;
  const h = (pose.heading * Math.PI) / 180;
  const cx = pose.x + Math.sin(h) * ahead;
  const cy = pose.y + Math.cos(h) * ahead;
  const mpp =
    plane.onGround ? 4.4 : (plane.altitudeFt ?? 0) > 12_000 ? 26 : (plane.altitudeFt ?? 0) > 5000 ? 14 : 8;
  cam.cx += (cx - cam.cx) * factor;
  cam.cy += (cy - cam.cy) * factor;
  cam.mpp += (mpp - cam.mpp) * factor;
}

function windsockPoint(favored: Favored) {
  const want = favored === "13" ? "13R" : "31L";
  for (const runway of airport.runways) {
    if (runway.kind !== "runway") continue;
    const end = runway.ends.find((item) => item.id === want);
    const other = runway.ends.find((item) => item.id !== want);
    if (!end || !other) continue;
    const dx = other.at[0] - end.at[0];
    const dy = other.at[1] - end.at[1];
    const len = Math.hypot(dx, dy) || 1;
    return { x: end.at[0] + (-dy / len) * 140, y: end.at[1] + (dx / len) * 140 };
  }
  return { x: 200, y: 200 };
}

function drawWindsock(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  sock: { x: number; y: number },
  windDir: number | null,
  lighting: Lighting,
  now: number,
  reduced: boolean,
) {
  const { sx, sy } = worldToScreen(cam, width, height, sock.x, sock.y);
  const heading = ((windDir ?? 310) + 180) % 360;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.strokeStyle = lighting === "night" ? "#d9c7a4" : "#5c4632";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(0, -14);
  ctx.stroke();
  ctx.translate(0, -14);
  ctx.rotate(((90 - heading) * Math.PI) / 180);
  const flutter = reduced ? 0 : Math.sin(now / 220) * 0.08;
  ctx.rotate(flutter);
  const bands = ["#e0702f", "#f4f0e6", "#e0702f", "#f4f0e6"];
  bands.forEach((color, index) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(4 + index * 5, -3.2 + index * 0.35);
    ctx.lineTo(9 + index * 5, -2.4 + index * 0.35);
    ctx.lineTo(9 + index * 5, 2.4 - index * 0.35);
    ctx.lineTo(4 + index * 5, 3.2 - index * 0.35);
    ctx.closePath();
    ctx.fill();
  });
  ctx.restore();
}

function drawScale(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  lighting: Lighting,
  font: string,
) {
  const raw = cam.mpp * 110;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  const nice = (n >= 5 ? 5 : n >= 2 ? 2 : 1) * pow;
  const px = nice / cam.mpp;
  const label = nice >= 1000 ? `${nice / 1000} km` : `${Math.round(nice)} m`;
  const x = width - 36 - px;
  const y = height - 36;
  ctx.strokeStyle = lighting === "night" ? "#f3eadc" : "#2a2118";
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + px, y);
  ctx.moveTo(x, y - 4);
  ctx.lineTo(x, y + 1);
  ctx.moveTo(x + px, y - 4);
  ctx.lineTo(x + px, y + 1);
  ctx.stroke();
  ctx.font = `600 11px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(label, x + px / 2, y - 6);
  ctx.beginPath();
  ctx.moveTo(x - 18, y - 12);
  ctx.lineTo(x - 14, y - 2);
  ctx.lineTo(x - 22, y - 2);
  ctx.closePath();
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillText("N", x - 18, y - 14);
}

function overlaps(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function eggArea(egg: Egg) {
  if (egg.shape === "circle" && egg.r) return Math.PI * egg.r * egg.r;
  return 80_000;
}
