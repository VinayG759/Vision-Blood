// The empty stage: sky, fog, light and camera.
import * as T from "three";

export const S = new T.Scene();
const SKY = new T.Color(0x16293b);
S.background = SKY;
S.fog = new T.Fog(SKY, 90, 200);
export const cam = new T.PerspectiveCamera(32, 1, 2, 700);
S.add(new T.HemisphereLight(0xb9d6ee, 0x33465a, 2.3));
export const moon = new T.DirectionalLight(0xfff0d8, 2.6);
moon.position.set(-40, 62, 34);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 5, far: 170 });
moon.shadow.bias = -0.0008;
moon.shadow.normalBias = 0.1;
moon.target.position.set(8, 0, -6);
S.add(moon, moon.target);
