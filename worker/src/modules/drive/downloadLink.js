import { SignJWT, jwtVerify, errors } from 'jose';
import { getCompany } from '../../env.js';
import { signingKey } from '../../lib/signingKey.js';
import { DriveError } from './errors.js';

// 내려받기 서명 주소 (S5)
// 화면이 POST /files/:id/link 로 "60초짜리 표"를 받고, 그 주소로 브라우저가 바로 받는다.
// - 주소에 로그인 토큰을 싣지 않아도 되고(표는 그 파일·그 사람·60초만 유효), 받는 순간에도 권한을 다시 확인
const AUDIENCE = 'drive-download'; // 로그인 토큰과 섞여 쓰이지 않게 용도 표시
export const LINK_SECONDS = 60;
// 서명 열쇠: 회사마다 다른 '내려받기 주소' 전용 열쇠 (lib/signingKey.js, 2026-12-22)
//   예전에는 로그인 토큰과 같은 JWT_SECRET 을 그대로 썼다 (audience 로만 구분)
const key = () => signingKey('download');

export async function signDownload(userId, fileId, { inline = false } = {}) {
  // cid: 회사 코드 (멀티 테넌시, 2026-12-18) — 다른 회사 쿠키로 이 주소를 열면 그 회사 DB 의 같은 번호 파일 · 사람으로 확인하게 되므로 거절
  return new SignJWT({ uid: userId, fid: fileId, inline, cid: getCompany()?.slug ?? null })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${LINK_SECONDS}s`)
    .sign(await key());
}

export async function verifyDownload(token) {
  try {
    const { payload: p } = await jwtVerify(String(token), await key(), { audience: AUDIENCE, algorithms: ['HS256'] });
    if ((p.cid ?? null) !== (getCompany()?.slug ?? null)) throw new Error('other company link');
    return { userId: Number(p.uid), fileId: Number(p.fid), inline: Boolean(p.inline) };
  } catch (err) {
    throw new DriveError(410, err instanceof errors.JWTExpired ? '내려받기 주소가 만료됐어요. 다시 눌러 주세요.' : '잘못된 내려받기 주소예요.');
  }
}
