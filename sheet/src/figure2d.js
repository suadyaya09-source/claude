// The little ink figure that lives on the sheet.
import { INK } from './paper.js';

// pose: { walk, amp, crouch, arm:[a,b], back:[a,b], lean, head, sit, bob }
export function drawFigure(ctx, x, y, h, face, pose, k, alpha = 1) {
  const f = face >= 0 ? 1 : -1;
  const P = pose || {};
  const crouch = P.crouch || 0, sit = P.sit || 0;
  const walk = P.walk || 0, amp = P.amp || 0;
  const lean = (P.lean || 0) + crouch * 0.45;
  const bob = (P.bob || 0) * h;
  ctx.save();
  ctx.translate(x * k, y * k);
  ctx.scale(k, k);
  const ink = (a) => `rgba(${INK},${a * alpha})`;
  const lw = Math.max(1.05, h * 0.034);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  // hip and shoulder positions (feet at 0,0, up is -y)
  const hipY = -h * (0.47 - crouch * 0.2 - sit * 0.33) + bob;
  const hipX = f * (crouch * 0.05 + sit * -0.02) * h;
  const torso = h * 0.33;
  const shX = hipX + f * Math.sin(lean) * torso;
  const shY = hipY - Math.cos(lean) * torso;
  const headX = shX + f * (Math.sin(lean) * h * 0.11 + (P.head || 0) * h * 0.02);
  const headY = shY - Math.cos(lean) * h * 0.115;

  // legs: thigh + shin with knee
  const leg = (phase, back) => {
    const sw = Math.sin(phase) * amp;
    let fx, fy, kx, ky;
    if (sit > 0.5) {
      fx = hipX + f * h * (0.3 + (back ? -0.02 : 0.03)); fy = 0;
      kx = hipX + f * h * 0.2; ky = hipY - h * 0.03;
    } else {
      fx = hipX + f * (sw * h * 0.16 + crouch * h * (back ? -0.05 : 0.12));
      fy = -Math.max(0, Math.cos(phase) * amp) * h * 0.04 * (amp > 0 ? 1 : 0);
      kx = (hipX + fx) / 2 + f * h * (0.025 + crouch * 0.16);
      ky = (hipY + fy) / 2 - crouch * h * 0.02;
    }
    ctx.strokeStyle = ink(back ? 0.7 : 0.92);
    ctx.lineWidth = lw * 1.05;
    ctx.beginPath(); ctx.moveTo(hipX, hipY); ctx.lineTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + f * h * 0.045, fy); ctx.stroke();
  };
  const arm = (ang, bend, back) => {
    const sx = shX + f * (back ? -0.02 : 0.02) * h, sy = shY + h * 0.02;
    const l1 = h * 0.17, l2 = h * 0.16;
    const ex = sx + f * Math.sin(ang) * l1, ey = sy + Math.cos(ang) * l1;
    const a2 = ang + bend;
    const hx = ex + f * Math.sin(a2) * l2, hy = ey + Math.cos(a2) * l2;
    ctx.strokeStyle = ink(back ? 0.72 : 0.95);
    ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.fillStyle = ink(back ? 0.72 : 0.95);
    ctx.beginPath(); ctx.arc(hx, hy, lw * 0.95, 0, 7); ctx.fill();
  };
  const back = P.back || [Math.sin(walk + Math.PI) * amp * 0.5 + 0.05, 0.15];
  const front = P.arm || [Math.sin(walk) * amp * 0.5 + 0.05, 0.15];

  arm(back[0], back[1], true);
  leg(walk + Math.PI, true);
  // robe
  const hemY = sit > 0.5 ? hipY + h * 0.06 : -h * (0.13 + crouch * 0.12) + bob * 0.5;
  const sway = Math.sin(walk) * amp * h * 0.015;
  ctx.fillStyle = ink(0.9);
  ctx.beginPath();
  const swl = h * 0.075, hem = h * (0.105 + crouch * 0.03);
  ctx.moveTo(shX - swl, shY);
  ctx.lineTo(shX + swl, shY);
  if (sit > 0.5) {
    ctx.lineTo(hipX + f * h * 0.26, hipY - h * 0.01);
    ctx.lineTo(hipX + f * h * 0.27, hemY);
    ctx.lineTo(hipX - f * h * 0.08, hemY);
  } else {
    ctx.quadraticCurveTo(hipX + h * 0.095, hipY, hipX + hem + sway, hemY);
    ctx.lineTo(hipX - hem + sway, hemY);
    ctx.quadraticCurveTo(hipX - h * 0.095, hipY, shX - swl, shY);
  }
  ctx.closePath();
  ctx.fill();
  leg(walk, false);
  // head
  ctx.fillStyle = ink(0.95);
  ctx.beginPath(); ctx.arc(headX, headY, h * 0.066, 0, Math.PI * 2); ctx.fill();
  arm(front[0], front[1], false);
  ctx.restore();
}

// angle for an arm to reach a target (local frame: f = facing)
export function aimAngle(fx, fy, h, face, tx, ty, lean = 0) {
  const shX = fx + face * Math.sin(lean) * h * 0.33;
  const shY = fy - h * 0.47 - Math.cos(lean) * h * 0.33 + h * 0.02;
  const vx = (tx - shX) * face, vy = ty - shY;
  return { a: Math.atan2(vx, vy), d: Math.hypot(vx, vy) / h };
}
