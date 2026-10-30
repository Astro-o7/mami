import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { kickerProfile, type Flight, type Kicker } from '../lib/park';

export interface SceneJump {
  id: string;
  color: string;
  flight: Flight;
}

const WIDTH = 6; // kicker width, m

/**
 * The kicker in 3D with every jump as an arc over it. The selected jump is drawn bold and
 * replayed with a rider dot; `play` changes start a replay.
 */
export function ParkScene({ kicker, jumps, selected, play }: { kicker: Kicker; jumps: SceneJump[]; selected: string | null; play: number }) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ set: (k: Kicker, j: SceneJump[], sel: string | null) => void; replay: () => void } | null>(null);

  useEffect(() => {
    const el = host.current!;
    const css = getComputedStyle(document.documentElement);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(css.getPropertyValue('--bg').trim() || '#0b1324');
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
    camera.position.set(4, 3, 20);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(5, -3.2, 0);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 6;
    controls.maxDistance = 60;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8899bb, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-6, 12, 8);
    scene.add(sun);

    const world = new THREE.Group();
    scene.add(world);
    let rider: THREE.Mesh | null = null;
    let riderPath: THREE.Vector3[] = [];
    let anim = 0;
    let raf = 0;

    const render = () => {
      raf = 0;
      const moving = controls.update();
      if (rider && anim < 1) {
        anim = Math.min(1, anim + 1 / 70);
        const i = anim * (riderPath.length - 1);
        const a = riderPath[Math.floor(i)];
        const b = riderPath[Math.min(riderPath.length - 1, Math.ceil(i))];
        rider.position.lerpVectors(a, b, i - Math.floor(i));
        rider.visible = true;
      }
      renderer.render(scene, camera);
      if (moving || (rider && anim < 1)) raf = requestAnimationFrame(render);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(render);
    };
    controls.addEventListener('change', kick);

    const set = (k: Kicker, js: SceneJump[], sel: string | null) => {
      world.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      world.clear();

      // snow: the profile pushed out sideways
      const prof = kickerProfile(k);
      const pos: number[] = [];
      const idx: number[] = [];
      prof.forEach(([x, y], i) => {
        pos.push(x, y, -WIDTH / 2, x, y, WIDTH / 2);
        if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      world.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.9, side: THREE.DoubleSide })));
      // side walls so it reads as a built jump
      for (const z of [-WIDTH / 2, WIDTH / 2]) {
        const shape = new THREE.Shape();
        // a slab of snow under the profile, so the side shows the shape of the jump
        const depth = 1.4;
        shape.moveTo(prof[0][0], prof[0][1]);
        prof.forEach(([x, y]) => shape.lineTo(x, y));
        for (let i = prof.length - 1; i >= 0; i--) shape.lineTo(prof[i][0], prof[i][1] - depth);
        const wall = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0xd5e2f5, roughness: 1, side: THREE.DoubleSide }));
        wall.position.z = z;
        world.add(wall);
      }
      // the lip and the knuckle as lines, like the dye lines a park crew sprays
      const mark = (x: number, color: number) => {
        const y = prof.find((p) => p[0] >= x)![1] + 0.03;
        const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, y, -WIDTH / 2), new THREE.Vector3(x, y, WIDTH / 2)]);
        world.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color })));
      };
      mark(0, 0x2f7df6);
      mark(k.table, 0xe5484d);

      rider = null;
      js.forEach((j, n) => {
        const z = js.length > 1 ? ((n / (js.length - 1)) * 2 - 1) * (WIDTH / 2 - 1) : 0;
        const pts = j.flight.points.map(([x, y]) => new THREE.Vector3(x, y + 0.35, z));
        const on = j.id === sel;
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, on ? 0.12 : 0.05, 8, false),
          new THREE.MeshStandardMaterial({ color: j.color, transparent: !on && sel != null, opacity: !on && sel != null ? 0.35 : 1 })
        );
        world.add(tube);
        const land = new THREE.Mesh(new THREE.CircleGeometry(on ? 0.35 : 0.2, 24), new THREE.MeshBasicMaterial({ color: j.color }));
        const [lx, ly] = j.flight.points[j.flight.points.length - 1];
        land.position.set(lx, ly + 0.04, z);
        land.lookAt(lx, ly + 1, z);
        world.add(land);
        if (on) {
          rider = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 14), new THREE.MeshStandardMaterial({ color: j.color, emissive: j.color, emissiveIntensity: 0.4 }));
          rider.visible = false;
          world.add(rider);
          riderPath = pts;
          anim = 1;
          rider.position.copy(pts[pts.length - 1]);
          rider.visible = true;
        }
      });
      kick();
    };

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      kick();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    api.current = {
      set,
      replay: () => {
        anim = 0;
        kick();
      }
    };
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
  }, []);

  useEffect(() => api.current?.set(kicker, jumps, selected), [kicker, jumps, selected]);
  useEffect(() => {
    if (play) api.current?.replay();
  }, [play]);

  return <div ref={host} className="park-scene" />;
}
