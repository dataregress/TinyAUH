"use client";

import { useEffect, useRef } from "react";
import airport from "@/data/airport.json";
import type { LiveAircraft } from "@/lib/aircraft";
import {
  distanceToRing,
  fitCamera,
  pointInRing,
  screenToWorld,
  worldToScreen,
  zoomAt,
  type Camera,
} from "@/lib/geo";
import type { Lighting } from "@/lib/lighting";
import { advance, ingest, projectAhead, type Pose, type Track } from "@/lib/motion";
import type { Favored } from "@/lib/runways";
import { drawAircraft, drawPath, drawTag, type Tag } from "@/components/map/draw-aircraft";
import { drawLabels } from "@/components/map/draw-field";
import { drawClouds } from "@/components/map/clouds";
import type { Scenery } from "@/components/map/illustration";
import { TileLayer } from "@/components/map/tile-layer";
import { flightTitle } from "@/lib/airlines";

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
  feedSeq,
  clockSkew,
  tags,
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
  feedSeq: number;
  clockSkew: number;
  tags: Record<string, Tag>;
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
    feedSeq,
    clockSkew,
    tags,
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
      feedSeq,
      clockSkew,
      tags,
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
  const trailsRef = useRef(new Map<string, { t: number; points: [number, number][] }>());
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
      seenFeed: -1,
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
    const tiles = new TileLayer();
    let tilesPending = true;
    let cancelled = false;
    fetch("/scenery.json")
      .then((response) => (response.ok ? (response.json() as Promise<Scenery>) : null))
      .then((scenery) => {
        if (cancelled || !scenery) return;
        tiles.setScenery(scenery);
        state.staticKey = "";
      })
      .catch(() => undefined);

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
      if (props.feedSeq !== state.seenFeed) {
        state.seenFeed = props.feedSeq;
        ingest(tracksRef.current, props.aircraft, props.clockSkew, Date.now());
      }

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

      const wall = Date.now();
      const poses = new Map<string, { pose: Pose; plane: LiveAircraft; fade: number; track: Track }>();
      for (const [hex, track] of tracksRef.current) {
        const pose = advance(track, wall);
        if (!pose) continue;
        const quiet = wall - track.lastSeen;
        const parked = track.plane.onGround && track.plane.gsKt < 2;
        const fade = parked ? (quiet > 30_000 ? 0.82 : 1) : Math.max(0, Math.min(1, 1 - (quiet - 8000) / 17_000));
        if (fade <= 0) continue;
        poses.set(hex, { pose, plane: track.plane, fade, track });
      }
      const live = [...poses.values()].filter((item) => wall - item.track.lastSeen < 10_000).map((item) => item.plane);

      let followPlane: LiveAircraft | null = null;
      if (props.tv && !state.paused) {
        if (!state.followHex || now > state.followUntil || !poses.has(state.followHex)) {
          const next = chooseFollow(live, state.followHex);
          state.followHex = next;
          state.followUntil = now + 42_000;
        }
        followPlane = state.followHex ? (poses.get(state.followHex)?.plane ?? null) : null;
      }
      const flyPlane = now < state.flyUntil && props.selectedHex ? (poses.get(props.selectedHex)?.plane ?? null) : null;
      const focus = flyPlane ?? followPlane;
      if (focus) {
        const item = poses.get(focus.hex);
        if (item) {
          const snap = reduced || (now >= state.flyUntil && !followPlane);
          easeCamera(camRef.current, focus, item.pose, snap ? 1 : 0.07);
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
      if (key !== state.staticKey || tilesPending) {
        state.staticKey = key;
        staticCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const params = { lighting: props.lighting, closedRef: props.closedRef, favored: props.favored, font: props.font };
        tilesPending = !tiles.draw(staticCtx, camRef.current, w, h, dpr, params);
        drawClouds(staticCtx, camRef.current, w, h, props.lighting);
        drawLabels(staticCtx, camRef.current, w, h, props.lighting, props.font);
      }

      liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      liveCtx.clearRect(0, 0, w, h);
      const night = props.lighting === "night";
      const cam = camRef.current;
      const trails = trailsRef.current;
      for (const [hex, item] of poses) {
        if (item.plane.onGround) {
          trails.delete(hex);
          continue;
        }
        let trail = trails.get(hex);
        if (!trail) {
          trail = { t: 0, points: [] };
          trails.set(hex, trail);
        }
        if (wall - trail.t > 1500) {
          trail.t = wall;
          trail.points.push([item.pose.x, item.pose.y]);
          if (trail.points.length > 40) trail.points.shift();
        }
        const points = [...trail.points, [item.pose.x, item.pose.y] as [number, number]];
        const tag = props.tags[hex];
        const color =
          tag?.kind === "arr"
            ? night ? "rgba(111, 211, 196, 0.5)" : "rgba(15, 125, 110, 0.45)"
            : tag?.kind === "dep"
              ? night ? "rgba(244, 185, 104, 0.5)" : "rgba(180, 96, 15, 0.45)"
              : night ? "rgba(240, 236, 228, 0.3)" : "rgba(255, 255, 255, 0.45)";
        drawPath(liveCtx, points, cam, w, h, color, false);
      }
      for (const hex of trails.keys()) if (!poses.has(hex)) trails.delete(hex);

      const selectedItem = props.selectedHex ? poses.get(props.selectedHex) : undefined;
      if (selectedItem) {
        const ahead = projectAhead(selectedItem.track, selectedItem.pose, selectedItem.plane.onGround ? 20 : 45, 8);
        if (ahead.length) {
          drawPath(
            liveCtx,
            [[selectedItem.pose.x, selectedItem.pose.y], ...ahead],
            cam,
            w,
            h,
            night ? "rgba(255, 228, 170, 0.9)" : "rgba(255, 252, 244, 0.95)",
            true,
          );
        }
      }

      const ordered = [...poses.values()].sort((a, b) => a.pose.alt - b.pose.alt);
      const drawn: {
        plane: LiveAircraft;
        lx: number;
        ly: number;
        selected: boolean;
        hovered: boolean;
        span: number;
        alt: number;
      }[] = [];
      const screenPoses = new Map<string, { sx: number; sy: number; span: number; x: number; y: number }>();
      for (const item of ordered) {
        const mark = drawAircraft({
          ctx: liveCtx,
          plane: item.plane,
          pose: item.pose,
          cam,
          width: w,
          height: h,
          selected: item.plane.hex === props.selectedHex,
          hovered: item.plane.hex === hoverRef.current,
          night,
          time: now,
          fade: item.fade,
        });
        if (!mark) continue;
        screenPoses.set(item.plane.hex, { sx: mark.sx, sy: mark.sy, span: mark.span, x: item.pose.x, y: item.pose.y });
        drawn.push({
          plane: item.plane,
          lx: mark.lx,
          ly: mark.ly,
          selected: item.plane.hex === props.selectedHex,
          hovered: item.plane.hex === hoverRef.current,
          span: mark.span,
          alt: item.pose.alt,
        });
      }
      posesRef.current = screenPoses;
      drawn.sort(
        (a, b) =>
          Number(b.selected) - Number(a.selected) ||
          Number(b.hovered) - Number(a.hovered) ||
          Number(!!props.tags[b.plane.hex]) - Number(!!props.tags[a.plane.hex]) ||
          b.span - a.span,
      );
      const boxes: { x: number; y: number; w: number; h: number }[] = [];
      for (const item of drawn) {
        const tag = props.tags[item.plane.hex] ?? null;
        const moving = item.plane.gsKt >= 3 || !item.plane.onGround;
        const wanted =
          item.selected ||
          item.hovered ||
          (cam.mpp < 2.2) ||
          (cam.mpp < 14 && moving) ||
          (!!tag && moving && cam.mpp < 40);
        if (!wanted) continue;
        const title = tag?.flight ? flightTitle(tag.flight) || tag.flight : flightTitle(item.plane.callsign) || item.plane.registration || item.plane.typeCode;
        if (!title) continue;
        const guess = title.length * 7 + (tag ? 58 : 14);
        const box = { x: item.lx - guess / 2, y: item.ly - 10, w: guess, h: 20 };
        if (!item.selected && !item.hovered && boxes.some((other) => overlaps(box, other))) continue;
        const size = drawTag(liveCtx, {
          title,
          tag,
          x: item.lx,
          y: item.ly,
          font: props.font,
          night,
          strong: item.selected,
        });
        boxes.push({ x: item.lx - size.w / 2, y: item.ly - size.h / 2, w: size.w, h: size.h });
      }

      drawWindsock(liveCtx, camRef.current, w, h, sockRef.current, props.windDir, props.lighting, now, reduced);
      drawScale(liveCtx, camRef.current, w, h, props.lighting, props.font);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      cancelled = true;
      tiles.clear();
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
  const alt = plane.altitudeFt ?? 0;
  const ahead = plane.onGround ? Math.min(60, plane.gsKt * 3) : alt > 8000 ? 0 : 400;
  const h = (pose.heading * Math.PI) / 180;
  const cx = pose.x + Math.sin(h) * ahead;
  const cy = pose.y + Math.cos(h) * ahead;
  const mpp = plane.onGround ? (plane.gsKt > 40 ? 2.6 : 1.3) : alt > 12_000 ? 24 : alt > 5000 ? 12 : alt > 1500 ? 6 : 3.4;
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
  ctx.strokeStyle = lighting === "night" ? "#c9ced6" : "#3c444e";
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
  ctx.strokeStyle = lighting === "night" ? "#eceef2" : "#1f242b";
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
