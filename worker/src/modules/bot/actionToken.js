import { SignJWT, jwtVerify } from 'jose';
import { getCompany } from '../../env.js';
import { randomHex } from '../../lib/crypto.js';
import { signingKey } from '../../lib/signingKey.js';

// 봇이 화면에 건네는 "서명된 표" (DB 없이 확인 대기·공유를 처리하려고)
//   bot-action: 확인 카드 → 사람이 [실행]을 누르면 그 표로 작업 실행 (누가·어느 방·어느 도구·어떤 값)
//   bot-share : 나만 보는 봇 답 → [방에 공유]를 누르면 그 내용 그대로 방에 저장 (화면이 내용을 바꿔 보낼 수 없게)
// 서명 열쇠: 회사마다 · audience 마다 다른 열쇠 (lib/signingKey.js, 2026-12-22) → 'bot:bot-action', 'bot:bot-share'
//   예전에는 로그인 표와 같은 JWT_SECRET 을 그대로 쓰고 audience 로만 구분했다 (로그인 표에는 audience 가 없고, 이 표에는 sub 가 없음)
//   이제는 열쇠부터 달라서, 확인 카드 표를 공유 표로(또는 반대로) 내밀어도 서명 단계에서 거절된다. audience 검사도 그대로 둠
const key = (audience) => signingKey(`bot:${audience}`);

export async function signPayload(payload, audience, expires) {
  // cid: 회사 코드 (멀티 테넌시, 2026-12-18) — 다른 회사에서는 이 표를 쓸 수 없게
  return new SignJWT({ p: payload, cid: getCompany()?.slug ?? null }).setProtectedHeader({ alg: 'HS256' }).setAudience(audience).setJti(randomHex(8)).setIssuedAt().setExpirationTime(expires).sign(await key(audience));
}

// 위조·만료·다른 용도면 null
export async function verifyPayload(token, audience) {
  try {
    const { payload } = await jwtVerify(String(token ?? ''), await key(audience), { algorithms: ['HS256'], audience });
    if ((payload.cid ?? null) !== (getCompany()?.slug ?? null)) return null; // 다른 회사에서 만든 표
    return payload.p && typeof payload.p === 'object' ? { ...payload.p, jti: payload.jti, exp: payload.exp } : null;
  } catch {
    return null;
  }
}

// 한 번만 쓰기: 같은 표로 두 번 실행되지 않게 (실시간 객체 하나의 메모리. 표가 만료되면 기록도 지움)
const used = new Map(); // jti → 만료 시각(ms)
export function useOnce({ jti, exp }) {
  const now = Date.now();
  for (const [k, until] of used) if (until <= now) used.delete(k);
  if (!jti || used.has(jti)) return false;
  used.set(jti, (exp ?? 0) * 1000 || now + 3600_000);
  return true;
}
