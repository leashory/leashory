// How the falcon behaves: bursts of wing beats and glides, a body that answers every beat, a head that looks around.
const TAU = Math.PI * 2,
  cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
  ss = (x) => {
    x = cl(x);
    return x * x * (3 - 2 * x);
  },
  mix = (a, b, t) => a + (b - a) * t;
const rnd = (n) => {
  const x = Math.sin(n * 127.1 + 3.7) * 43758.5453;
  return x - Math.floor(x);
};
// one beat: the way down is a little quicker than the way up
const wave = (p) => Math.sin(p - 0.3 * Math.cos(p)),
  slope = (p) => (Math.cos(p - 0.3 * Math.cos(p)) * (1 + 0.3 * Math.sin(p))) / 1.15;
export class Flight {
  constructor() {
    this.t = 0;
    this.ph = 0;
    this.pw = 0.9;
    this.look = [0, 0];
    this.goal = [0, 0];
    this.next = 0.8;
    this.n = 1;
    this.blink = 2;
    this.dip = 0;
    this.dv = 0;
    this.tp = 9;
    this.grip = 0;
    this.leave = 0;
    this.gl = 0;
    this.br = 0;
    this.fan = 0;
    this.turn = 0;
  }
  // speed 0..1, brake 0..1 while landing, rest 0..1 on the hand, side: sideways speed of the bird, calm: no motion
  step(dt, { speed, brake, glide, rest, land, grip, leave, side, calm }) {
    if (calm)
      return {
        pose: {
          uA: mix(0.1, -0.1, rest),
          uH: mix(-0.06, 0.1, rest),
          uF: 0,
          uFold: rest * 0.5,
          uTw: 0,
          uT: 0,
          uGust: 0,
          uLift: rest * -0.5,
          uSweep: rest * 0.3,
          uTail: 0,
          uFan: 0,
          uHead: 0,
          uNeck: 0,
          uTurn: 0,
          uBlink: 0,
          uLegs: ss(land * 3 - 1.3),
          uDip: 0,
          uBreath: 0,
        },
        y: 0,
        x: 0,
        rz: 0,
        ry: 0,
      };
    this.t += dt * 0.62;
    const t = this.t,
      ease = (k) => 1 - Math.exp(-dt * k),
      air = 1 - rest,
      held = ss((land - 0.8) / 0.16);
    // glide: wings still, nose down. brake: body upright, wings high, tail wide
    this.gl += (glide - this.gl) * ease(4.5);
    this.br += (brake - this.br) * ease(6);
    glide = this.gl;
    brake = this.br;
    // beats come in bursts; between them it glides
    const burst = ss(Math.sin(t * 1.35 + 0.9 + 1.1 * Math.sin(t * 0.31)) * 1.9 + 0.85),
      need = cl(Math.max(Math.max(burst * 0.72, speed * 1.15) * (1 - glide) * (1 - held), brake * 1.05));
    this.pw += (need * air - this.pw) * ease(need * air > this.pw ? 2.4 : 1.4);
    const pw = this.pw;
    this.ph += dt * TAU * mix(0.5, 0.98, cl(pw * 0.75 + brake * 0.4));
    const p = this.ph;
    // perched: now and then it shakes its feathers into place
    const s = t % 7.3,
      shake = rest * ss(s * 5) * ss((0.75 - s) * 4),
      wob = Math.sin(t * 34) * shake;
    const drift = Math.sin(t * 0.83) * 0.05 + Math.sin(t * 1.9 + 1) * 0.025,
      W = wave(p),
      up = Math.max(0, -slope(p - 0.25));
    const A =
        (mix(0.09 + drift, 0.25 + 0.56 * W, pw) - brake * 0.16 - glide * 0.05) * air +
        rest * (-0.02 + 0.014 * Math.sin(t * 1.7) + wob * 0.09 - shake * 0.12),
      H =
        (-0.4 * pw * slope(p - 0.55) + (1 - pw) * (0.02 + 0.05 * Math.sin(t * 1.3))) * air +
        rest * (0.08 + wob * 0.12),
      F =
        (-0.46 * pw * slope(p - 1.05) + (1 - pw) * (-0.04 + 0.06 * Math.sin(t * 2.3))) * air +
        rest * (0.05 + wob * 0.16),
      fold =
        air * (glide * 0.16 + pw * 0.34 * up + (1 - pw) * 0.05 * (1 + Math.sin(t * 0.7))) +
        rest * (0.62 - 0.2 * shake);
    // the moment the feet touch, the legs take the weight; before leaving it crouches and lifts its wings for one full beat
    if (grip && !this.grip) this.tp = 0;
    if (leave && !this.leave) {
      this.tp = 0;
      if (pw < 0.12) this.ph = -4.5;
    }
    this.grip = grip;
    this.leave = leave;
    this.tp += dt;
    const push = this.tp < 0.4 ? -(leave ? 3.4 : 4.2) * Math.sin((Math.PI * this.tp) / 0.4) : 0;
    this.dv += (push - this.dip * 62 - this.dv * 11) * dt;
    this.dip = cl(this.dip + this.dv * dt, -0.12, 0.05);
    const dip = (this.dip + Math.sin(t * 1.7) * 0.008) * rest;
    // quick glances with stillness between them
    if (t > this.next) {
      this.n++;
      this.goal = [
        (rnd(this.n) - 0.97) * mix(0.5, 0.75, rest),
        (rnd(this.n + 50) - 0.5) * mix(0.14, 0.4, rest),
      ];
      this.next = t + mix(1.3, 0.7, rest) + rnd(this.n + 9) * 2;
    }
    this.look[0] += (this.goal[0] - this.look[0]) * ease(5.5);
    this.look[1] += (this.goal[1] - this.look[1]) * ease(5.5);
    if (t > this.blink + 0.17) this.blink = t + 1.4 + rnd(this.n + t) * 3.2;
    const bl = t > this.blink ? Math.sin(((t - this.blink) / 0.17) * Math.PI) : 0;
    this.turn += (cl(side * 0.5, -1, 1) - this.turn) * ease(2);
    this.fan +=
      (0.06 + brake * 0.5 + (1 - pw) * 0.12 * air + Math.abs(this.turn) * 0.15 - this.fan) * ease(2.8);
    // the body rises as the wings go down and sinks while they go up; the head stays almost still
    const loose = 1 - held,
      y = (0.085 * pw * air * Math.sin(p - 0.75) + (1 - pw) * air * 0.035 * Math.sin(t * 1.1)) * loose + dip,
      rz =
        air * loose * (0.055 * pw * Math.cos(p - 0.4) + 0.025 * Math.sin(t * 0.9)) +
        brake * 0.4 -
        glide * 0.17 +
        shake * wob * 0.02;
    return {
      pose: {
        uA: A,
        uH: H,
        uF: F,
        uFold: fold,
        uTw: air * pw * 0.16 * slope(p - 0.3),
        uT: t,
        uGust: mix(0.35, 1, Math.max(speed, brake, pw * 0.5)) * air + rest * 0.12 + shake,
        uLift: rest * -0.45 - brake * 0.24 * air,
        uSweep: rest * 0.3,
        uTail:
          air * (-0.07 * pw * Math.cos(p - 1.1) + 0.04 * Math.sin(t * 1.2)) -
          brake * 0.22 +
          rest * (0.03 * Math.sin(t * 1.7) + shake * 0.05 * Math.sin(t * 26)),
        uFan: this.fan,
        uHead: this.look[1] - rz * 0.8,
        uNeck: -(y - dip) * 0.75 - dip * 0.3,
        uTurn: this.look[0],
        uBlink: bl,
        uLegs: ss((land - 0.36) / 0.36),
        uDip: -dip,
        uBreath: Math.sin(t * mix(3.4, 2.2, rest)),
      },
      y,
      x: loose * air * pw * 0.03 * Math.cos(p),
      rz,
      ry: -this.turn * 0.16,
    };
  }
}
