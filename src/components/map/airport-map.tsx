"use client";

import { useEffect, useRef } from "react";
import airport from "@/data/airport.json";
import type { LiveAircraft } from "@/lib/aircraft";
import { distanceToRing, fitCamera, pointInRing, type Camera } from "@/lib/geo";
import {
  MAX_TILT,
  makeView,
  planeCam,
  planeTransform,
  toViewport,
  viewKey,
  viewportToWorld,
  worldToViewport,
  zoomAtViewport,
  type View,
} from "@/lib/view";
import type { Lighting } from "@/lib/lighting";
import { advance, ingest, projectAhead, type Pose, type Track } from "@/lib/motion";
import type { Favored } from "@/lib/runways";
import { drawAircraft, drawPath, drawTag, type Tag } from "@/components/map/draw-aircraft";
import { drawLabels } from "@/components/map/draw-field";
import { drawClouds } from "@/components/map/clouds";
import type { Scenery } from "@/components/map/illustration";
import { TileLayer } from "@/components/map/tile-layer";
import { flightTitle } from "@/lib/airlines";
import { drawBus, drawStop, drawVehicle } from "@/components/map/draw-ground";
import { BUS_STOPS, busesAt, clockText, departuresAt, type Bus, type BusStop } from "@/lib/transit";

export type MapInfo = {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  rows?: { label: string; value: string }[];
};

type Marker = { id: string; sx: number; sy: number; r: number; info: () => MapInfo };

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
  vehicles,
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
  tilt,
  resumeToken,
  onSelect,
  onFollow,
  onEgg,
  onInfo,
}: {
  aircraft: LiveAircraft[];
  vehicles: LiveAircraft[];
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
  tilt: boolean;
  resumeToken: number;
  onSelect: (hex: string | null) => void;
  onFollow: (state: FollowState) => void;
  onEgg: (egg: { id: string; title: string; body: string }) => void;
  onInfo: (info: MapInfo) => void;
}) {
  const liveRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef({
    aircraft,
    vehicles,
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
    tilt,
    resumeToken,
    onSelect,
    onFollow,
    onEgg,
    onInfo,
  });
  useEffect(() => {
    propsRef.current = {
      aircraft,
      vehicles,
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
      tilt,
      resumeToken,
      onSelect,
      onFollow,
      onEgg,
      onInfo,
    };
  });

  const camRef = useRef<Camera>({ cx: 0, cy: 0, mpp: 8 });
  const sizeRef = useRef({ w: 1, h: 1, dpr: 1, pdpr: 1 });
  const viewRef = useRef<View>(makeView(1, 1, 0, 0));
  const tracksRef = useRef(new Map<string, Track>());
  const vehicleTracksRef = useRef(new Map<string, Track>());
  const markersRef = useRef<Marker[]>([]);
  const posesRef = useRef(
    new Map<string, { sx: number; sy: number; span: number; x: number; y: number }>(),
  );
  const trailsRef = useRef(new Map<string, { t: number; points: [number, number][] }>());
  const hoverRef = useRef<string | null>(null);
  const sockRef = useRef({ x: 0, y: 0 });
  const readyRef = useRef(false);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const staticCanvas = document.createElement("canvas");
    const liveCanvas = liveRef.current;
    const overlay = overlayRef.current;
    const plane = planeRef.current;
    const wrap = wrapRef.current;
    if (!liveCanvas || !overlay || !plane || !wrap) return;
    const staticCtx = staticCanvas.getContext("2d");
    const liveCtx = liveCanvas.getContext("2d");
    const overlayCtx = overlay.getContext("2d");
    if (!staticCtx || !liveCtx || !overlayCtx) return;
    const startTilt = propsRef.current.tilt ? MAX_TILT : 0;

    const state = {
      drag: null as { x: number; y: number; wx: number; wy: number; moved: boolean } | null,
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
      tiltShown: startTilt,
      tiltFrom: startTilt,
      tiltTarget: startTilt,
      tiltStart: 0,
      sizedFor: -1,
      transform: "",
      lastClick: null as { t: number; x: number; y: number } | null,
      clickTimer: 0 as number | ReturnType<typeof setTimeout>,
      zoomAnim: null as { x: number; y: number; from: number; to: number; start: number } | null,
      camAnim: null as { from: Camera; to: Camera; start: number } | null,
      picked: null as string | null,
      hoverMark: null as string | null,
    };

    const setView = (tilt: number, sizedFor: number) => {
      const { w, h, dpr } = sizeRef.current;
      const next = makeView(w, h, sizedFor, tilt);
      const resized = viewKey(next) !== viewKey(viewRef.current) || state.sizedFor !== sizedFor;
      viewRef.current = next;
      if (resized) {
        state.sizedFor = sizedFor;
        const pdpr = Math.min(dpr, Math.sqrt(3_000_000 / Math.max(1, next.pw * next.ph)));
        sizeRef.current.pdpr = pdpr;
        for (const canvas of [staticCanvas, liveCanvas]) {
          canvas.width = Math.max(1, Math.floor(next.pw * pdpr));
          canvas.height = Math.max(1, Math.floor(next.ph * pdpr));
        }
        plane.style.left = `${w / 2 - next.ox}px`;
        plane.style.top = `${h / 2 - next.oy}px`;
        plane.style.width = `${next.pw}px`;
        plane.style.height = `${next.ph}px`;
        plane.style.transformOrigin = `${next.ox}px ${next.oy}px`;
        state.staticKey = "";
      }
      const transform = planeTransform(next);
      if (transform !== state.transform) {
        state.transform = transform;
        plane.style.transform = transform;
      }
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = { w: rect.width, h: rect.height, dpr, pdpr: sizeRef.current.pdpr };
      overlay.width = Math.max(1, Math.floor(rect.width * dpr));
      overlay.height = Math.max(1, Math.floor(rect.height * dpr));
      if (!readyRef.current && rect.width > 0) {
        camRef.current = fitCamera(airport.bounds, rect.width, rect.height);
        readyRef.current = true;
      }
      state.sizedFor = -1;
      setView(state.tiltShown, Math.max(state.tiltShown, state.tiltTarget));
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
      const rect = overlay.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const onPointerDown = (event: PointerEvent) => {
      overlay.setPointerCapture(event.pointerId);
      const point = localPoint(event);
      state.pointers.set(event.pointerId, point);
      state.camAnim = null;
      if (state.pointers.size === 1) {
        const [wx, wy] = viewportToWorld(camRef.current, viewRef.current, point.x, point.y);
        state.drag = { x: point.x, y: point.y, wx, wy, moved: false };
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
      if (state.pointers.size === 2 && state.pinch) {
        const [a, b] = [...state.pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        zoomAtViewport(camRef.current, viewRef.current, midX, midY, state.pinch.mpp * (state.pinch.dist / dist));
        pauseFollow(state);
        return;
      }
      if (state.drag && state.pointers.size === 1) {
        const dx = point.x - state.drag.x;
        const dy = point.y - state.drag.y;
        if (Math.hypot(dx, dy) > 4) state.drag.moved = true;
        const [nx, ny] = viewportToWorld(camRef.current, viewRef.current, point.x, point.y);
        camRef.current.cx += state.drag.wx - nx;
        camRef.current.cy += state.drag.wy - ny;
        if (state.drag.moved) pauseFollow(state);
        return;
      }
      hoverRef.current = pick(point.x, point.y);
      state.hoverMark = hoverRef.current ? null : (pickMarker(point.x, point.y)?.id ?? null);
      const next = hoverRef.current || state.hoverMark ? "pointer" : "grab";
      if (state.cursor !== next) {
        state.cursor = next;
        overlay.style.cursor = next;
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const point = localPoint(event);
      const wasClick = state.drag && !state.drag.moved && state.pointers.size <= 1;
      state.pointers.delete(event.pointerId);
      if (state.pointers.size < 2) state.pinch = null;
      state.drag = null;
      if (!wasClick) return;
      const t = performance.now();
      const last = state.lastClick;
      if (last && t - last.t < 320 && Math.hypot(point.x - last.x, point.y - last.y) < 28) {
        state.lastClick = null;
        clearTimeout(state.clickTimer);
        startZoom(point.x, point.y, event.shiftKey ? 2 : 0.5);
        return;
      }
      state.lastClick = { t, x: point.x, y: point.y };
      if (pick(point.x, point.y) || pickMarker(point.x, point.y)) {
        handleClick(point.x, point.y);
      } else {
        clearTimeout(state.clickTimer);
        state.clickTimer = setTimeout(() => handleClick(point.x, point.y), 300);
      }
    };

    const startZoom = (x: number, y: number, factor: number) => {
      const from = camRef.current.mpp;
      const to = Math.min(90, Math.max(0.65, from * factor));
      if (reduced) zoomAtViewport(camRef.current, viewRef.current, x, y, to);
      else state.zoomAnim = { x, y, from, to, start: performance.now() };
      pauseFollow(state);
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = overlay.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const factor = event.deltaY > 0 ? 1.08 : 0.92;
      state.zoomAnim = null;
      state.camAnim = null;
      zoomAtViewport(camRef.current, viewRef.current, sx, sy, camRef.current.mpp * factor);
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

    const pickMarker = (sx: number, sy: number) => {
      let best: { marker: Marker; d: number } | null = null;
      for (const marker of markersRef.current) {
        const d = Math.hypot(sx - marker.sx, sy - marker.sy);
        if (d <= marker.r && (!best || d < best.d)) best = { marker, d };
      }
      return best?.marker ?? null;
    };

    function pauseFollow(current: typeof state) {
      if (!propsRef.current.tv || current.paused) return;
      current.paused = true;
    }

    function handleClick(sx: number, sy: number) {
      const hex = pick(sx, sy);
      state.picked = null;
      if (hex) {
        propsRef.current.onSelect(hex);
        return;
      }
      const marker = pickMarker(sx, sy);
      if (marker) {
        state.picked = marker.id;
        propsRef.current.onInfo(marker.info());
        propsRef.current.onSelect(null);
        return;
      }
      const [x, y] = viewportToWorld(camRef.current, viewRef.current, sx, sy);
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

    overlay.addEventListener("pointerdown", onPointerDown);
    overlay.addEventListener("pointermove", onPointerMove);
    overlay.addEventListener("pointerup", onPointerUp);
    overlay.addEventListener("pointercancel", onPointerUp);
    overlay.addEventListener("wheel", onWheel, { passive: false });

    let frame = 0;
    const loop = (now: number) => {
      const props = propsRef.current;
      const target = props.tilt ? MAX_TILT : 0;
      if (target !== state.tiltTarget) {
        state.tiltFrom = state.tiltShown;
        state.tiltTarget = target;
        state.tiltStart = now;
      }
      const tiltK = reduced ? 1 : Math.min(1, (now - state.tiltStart) / 650);
      const eased = tiltK < 0.5 ? 2 * tiltK * tiltK : 1 - (-2 * tiltK + 2) ** 2 / 2;
      state.tiltShown = state.tiltFrom + (state.tiltTarget - state.tiltFrom) * eased;
      setView(state.tiltShown, tiltK < 1 ? Math.max(state.tiltFrom, state.tiltTarget) : state.tiltTarget);
      const view = viewRef.current;
      const { w, h, dpr, pdpr } = sizeRef.current;
      const pw = view.pw;
      const ph = view.ph;
      if (state.zoomAnim) {
        const k = Math.min(1, (now - state.zoomAnim.start) / 280);
        const e = 1 - (1 - k) ** 3;
        const mpp = state.zoomAnim.from * (state.zoomAnim.to / state.zoomAnim.from) ** e;
        zoomAtViewport(camRef.current, view, state.zoomAnim.x, state.zoomAnim.y, mpp);
        if (k >= 1) state.zoomAnim = null;
      }
      if (state.camAnim) {
        const { from, to, start } = state.camAnim;
        const k = Math.min(1, (now - start) / 1100);
        const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
        camRef.current.cx = from.cx + (to.cx - from.cx) * e;
        camRef.current.cy = from.cy + (to.cy - from.cy) * e;
        camRef.current.mpp = from.mpp * (to.mpp / from.mpp) ** e;
        if (k >= 1) state.camAnim = null;
      }
      if (props.feedSeq !== state.seenFeed) {
        state.seenFeed = props.feedSeq;
        ingest(tracksRef.current, props.aircraft, props.clockSkew, Date.now());
        ingest(vehicleTracksRef.current, props.vehicles, props.clockSkew, Date.now());
      }

      if (props.zoomToken && props.zoomToken.n !== state.zoomSeen) {
        state.zoomSeen = props.zoomToken.n;
        if (props.zoomToken.kind === "fit") {
          const home = fitCamera(airport.bounds, w, h);
          state.zoomAnim = null;
          state.flyUntil = 0;
          if (reduced) camRef.current = home;
          else state.camAnim = { from: { ...camRef.current }, to: home, start: now };
        } else {
          const factor = props.zoomToken.kind === "in" ? 0.8 : 1.25;
          zoomAtViewport(camRef.current, view, w / 2, h / 2, camRef.current.mpp * factor);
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
      const cam = planeCam(camRef.current, view);
      const key = [
        cam.cx.toFixed(2),
        cam.cy.toFixed(2),
        cam.mpp.toFixed(4),
        props.lighting,
        props.closedRef ?? "",
        props.favored,
        pw,
        ph,
        pdpr,
      ].join("|");
      if (key !== state.staticKey || tilesPending) {
        state.staticKey = key;
        staticCtx.setTransform(pdpr, 0, 0, pdpr, 0, 0);
        const params = { lighting: props.lighting, closedRef: props.closedRef, favored: props.favored, font: props.font };
        tilesPending = !tiles.draw(staticCtx, cam, pw, ph, pdpr, params);
        drawClouds(staticCtx, cam, pw, ph, props.lighting);
      }

      liveCtx.setTransform(1, 0, 0, 1, 0, 0);
      liveCtx.drawImage(staticCanvas, 0, 0);
      liveCtx.setTransform(pdpr, 0, 0, pdpr, 0, 0);
      overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      overlayCtx.clearRect(0, 0, w, h);
      const night = props.lighting === "night";
      const project = (x: number, y: number) => worldToViewport(camRef.current, view, x, y);
      drawLabels(overlayCtx, cam.mpp, w, h, project, props.lighting, props.font);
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
        drawPath(liveCtx, points, cam, pw, ph, color, false);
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
            pw,
            ph,
            night ? "rgba(255, 228, 170, 0.9)" : "rgba(255, 252, 244, 0.95)",
            true,
          );
        }
      }

      const markers: Marker[] = [];
      const groundTags: { id: string; title: string; lx: number; ly: number; strong: boolean; wanted: boolean }[] = [];
      const addMark = (
        id: string,
        mark: { sx: number; sy: number; r: number; lx: number; ly: number } | null,
        info: () => MapInfo,
        title: string,
        showTag: boolean,
      ) => {
        if (!mark) return;
        const [vx, vy] = toViewport(view, mark.sx, mark.sy);
        if (vx < -40 || vy < -40 || vx > w + 40 || vy > h + 40) return;
        const [ex] = toViewport(view, mark.sx + 1, mark.sy);
        const [lx, ly] = toViewport(view, mark.lx, mark.ly);
        markers.push({ id, sx: vx, sy: vy, r: Math.max(12, mark.r * Math.abs(ex - vx)), info });
        const strong = id === state.picked || id === state.hoverMark;
        groundTags.push({ id, title, lx, ly, strong, wanted: strong || showTag });
      };
      for (const stop of BUS_STOPS) {
        const id = `stop:${stop.code}`;
        const mark = drawStop({
          ctx: liveCtx,
          cam,
          width: pw,
          height: ph,
          x: stop.x,
          y: stop.y,
          night,
          highlight: id === state.picked,
        });
        addMark(id, mark, () => stopInfo(stop, Date.now()), stop.name, cam.mpp < 1.4);
      }
      for (const bus of busesAt(wall)) {
        const id = `bus:${bus.id}`;
        const mark = drawBus({
          ctx: liveCtx,
          cam,
          width: pw,
          height: ph,
          x: bus.x,
          y: bus.y,
          heading: bus.heading,
          fade: bus.fade,
          night,
          highlight: id === state.picked,
          moving: bus.speed > 0.5,
        });
        addMark(id, mark, () => busInfo(bus), `${bus.route} ${bus.title}`, cam.mpp < 2.4);
      }
      for (const [hex, track] of vehicleTracksRef.current) {
        const pose = advance(track, wall);
        if (!pose) continue;
        const quiet = wall - track.lastSeen;
        const fade = Math.max(0, Math.min(1, 1 - (quiet - 20_000) / 20_000));
        if (fade <= 0) continue;
        const vehicle = track.plane;
        const id = `veh:${hex}`;
        const mark = drawVehicle({
          ctx: liveCtx,
          cam,
          width: pw,
          height: ph,
          x: pose.x,
          y: pose.y,
          heading: pose.heading,
          kind: vehicle.vehicle ?? "Airside vehicle",
          fade,
          night,
          time: now,
          seed: hex.length + hex.charCodeAt(hex.length - 1),
          highlight: id === state.picked,
        });
        addMark(id, mark, () => vehicleInfo(vehicle, pose.speed), vehicle.callsign || vehicle.vehicle || "Vehicle", cam.mpp < 4);
      }
      markersRef.current = markers;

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
          width: pw,
          height: ph,
          selected: item.plane.hex === props.selectedHex,
          hovered: item.plane.hex === hoverRef.current,
          night,
          time: now,
          fade: item.fade,
        });
        if (!mark) continue;
        const [vx, vy] = toViewport(view, mark.sx, mark.sy);
        const [ex] = toViewport(view, mark.sx + 1, mark.sy);
        const [lx, ly] = toViewport(view, mark.lx, mark.ly);
        if (vx < -60 || vy < -60 || vx > w + 60 || vy > h + 60) continue;
        screenPoses.set(item.plane.hex, { sx: vx, sy: vy, span: mark.span * Math.abs(ex - vx), x: item.pose.x, y: item.pose.y });
        drawn.push({
          plane: item.plane,
          lx,
          ly,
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
        const size = drawTag(overlayCtx, {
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
      for (const item of groundTags) {
        if (!item.wanted) continue;
        const guess = item.title.length * 6.6 + 14;
        const box = { x: item.lx - guess / 2, y: item.ly - 10, w: guess, h: 20 };
        if (!item.strong && boxes.some((other) => overlaps(box, other))) continue;
        const size = drawTag(overlayCtx, {
          title: item.title,
          tag: null,
          x: item.lx,
          y: item.ly,
          font: props.font,
          night,
          strong: item.strong,
        });
        boxes.push({ x: item.lx - size.w / 2, y: item.ly - size.h / 2, w: size.w, h: size.h });
      }

      drawWindsock(overlayCtx, project(sockRef.current.x, sockRef.current.y), props.windDir, props.lighting, now, reduced);
      drawScale(overlayCtx, camRef.current, w, h, props.lighting, props.font);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      cancelled = true;
      tiles.clear();
      clearTimeout(state.clickTimer);
      overlay.removeEventListener("pointerdown", onPointerDown);
      overlay.removeEventListener("pointermove", onPointerMove);
      overlay.removeEventListener("pointerup", onPointerUp);
      overlay.removeEventListener("pointercancel", onPointerUp);
      overlay.removeEventListener("wheel", onWheel);
    };
  }, []);

  return (
    <div ref={wrapRef} className="absolute inset-0 touch-none overflow-hidden select-none">
      <div ref={planeRef} className="pointer-events-none absolute will-change-transform" aria-hidden>
        <canvas ref={liveRef} className="absolute inset-0 h-full w-full" />
      </div>
      <canvas
        ref={overlayRef}
        className="absolute inset-0 h-full w-full"
        role="img"
        aria-label="Live model of Zayed International Airport"
      />
    </div>
  );
}

function busInfo(bus: Bus): MapInfo {
  const where = bus.at
    ? `Waiting at ${bus.calls.find((call) => call.code === bus.at)?.name ?? "the stop"}.`
    : bus.calls.length
      ? `Next stop: ${bus.calls[0].name}.`
      : "Heading off the model.";
  return {
    id: `bus-${bus.id}`,
    eyebrow: "Scheduled bus · not live",
    title: `${bus.route} ${bus.title}`,
    body: `${where} Placed from the Abu Dhabi Mobility timetable, so it shows where the bus should be, not where it is.`,
    rows: bus.calls.slice(0, 4).map((call) => ({ label: call.name, value: clockText(call.at) })),
  };
}

function stopInfo(stop: BusStop, ms: number): MapInfo {
  const next = departuresAt(stop.code, ms, 5);
  return {
    id: `stop-${stop.code}`,
    eyebrow: `Bus stop ${stop.code}`,
    title: stop.name,
    body: next.length
      ? "Next timetabled buses, Abu Dhabi time."
      : "No timetabled buses in the next day.",
    rows: next.map((item) => ({
      label: `${item.route} ${item.title}${item.arrival ? ", ends here" : ""}`,
      value: clockText(item.at),
    })),
  };
}

function vehicleInfo(vehicle: LiveAircraft, speed: number): MapInfo {
  const kt = Math.round(speed / 0.514444);
  return {
    id: `vehicle-${vehicle.hex}`,
    eyebrow: "Airside vehicle · live ADS-B",
    title: vehicle.callsign || vehicle.vehicle || "Ground vehicle",
    body: `${vehicle.vehicle ?? "Airside vehicle"}, ${kt >= 2 ? `moving at ${kt} kt` : "standing still"}. It carries its own ADS-B transponder, so it appears in the same public feed as the aircraft. The type is a guess from its callsign.`,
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
  [sx, sy]: [number, number],
  windDir: number | null,
  lighting: Lighting,
  now: number,
  reduced: boolean,
) {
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
