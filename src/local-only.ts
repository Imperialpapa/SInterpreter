/**
 * 바깥으로 나가는 요청을 모두 막는다.
 *
 * 글, 목소리, 얼굴과 손 영상은 이 기기 안에서만 처리한다고 화면에 적어 두었다. 가져다 쓴 라이브러리 가운데
 * 사용 기록을 자기 회사로 보내는 것이 있어서(@mediapipe/tasks-vision), 같은 주소가 아니면 보내기 전에 거절한다.
 * 만들어진 앱에서는 index.html의 Content-Security-Policy가 한 번 더 막는다.
 */
export function keepLocal() {
  const g = globalThis as typeof globalThis & { __local?: boolean }; if (g.__local) return; g.__local = true;
  const own = g.fetch.bind(g);
  g.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), g.location.href);
    if (url.origin !== g.location.origin && !/^(blob|data):$/.test(url.protocol)) return Promise.reject(new TypeError(`이 앱은 바깥(${url.host})과 주고받지 않습니다`));
    return own(input, init);
  };
}
