import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

// ── 그림 글자 ────────────────────────────────────────────────────
const ICONS = {
  play: <path className="fill" d="M8 5.2v13.6L19 12z" />,
  pause: <path d="M8.5 5v14M15.5 5v14" strokeWidth="4.2" />,
  prev: <path d="M6 5.5v13M18 6v12l-8-6z" />,
  next: <path d="M18 5.5v13M6 6v12l8-6z" />,
  mic: <path d="M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />,
  file: <path d="M6 3.5h8l4 4v13H6zM13.5 3.5v4.5H18" />,
  camera: <path d="M3.5 8h4l1.8-3h5.4l1.8 3h4v11.5h-17zM12 10a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z" />,
  book: <path d="M12 6.5C9.5 4.5 6.500 4.300 3.500 5v13.500c3-.7 6-.5 8.500 1.500 2.500-2 5.500-2.200 8.500-1.500V5c-3-.7-6-.5-8.500 1.500zM12 6.500V20" />,
  tune: <path d="M4 8h8M18 8h2M4 16h2M12 16h8M15 5.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM9 13.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z" />,
  check: <path d="m5 12.500 4.500 4.500L19 7.500" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  pen: <path d="m4 20 1.200-5L16 4.200 19.800 8 9 18.800zM13.500 6.700l3.800 3.800" />,
  search: <path d="M11 4.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM16 16l4.500 4.500" />,
  zoom: <path d="M11 4.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM16 16l4.500 4.500M11 8.200v5.600M8.200 11h5.600" />,
  turn: <path d="M4.500 12a7.500 7.500 0 1 0 2.500-5.600M4.500 4.500v4h4" />,
  share: <path d="M12 15V4M8 8l4-4 4 4M5 13v7h14v-7" />,
  save: <path d="M12 4v11M8 11.200l4 4 4-4M5 19.500h14" />,
  loop: <path d="M4.500 11V9.500a3 3 0 0 1 3-3h11M15.500 3.500l3 3-3 3M19.500 13v1.500a3 3 0 0 1-3 3h-11M8.500 20.500l-3-3 3-3" />,
  trash: <path d="M5 7h14M9.500 7V4.500h5V7M7 7l.8 13h8.400L17 7" />,
  back: <path d="m14.500 5-7 7 7 7" />,
  forward: <path d="m9.500 5 7 7-7 7" />,
  out: <path d="M13.500 5H19v5.500M19 5l-9 9M17 14v5H5V7h5" />,
  stop: <path className="fill" d="M7 7h10v10H7z" />,
  slow: <path d="M12 4.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15zM12 8v4.200H8.600" />,
  add: <path d="M12 5v14M5 12h14" />,
  hand: <path d="M8 12V6.200a1.600 1.600 0 0 1 3.200 0V11M11.200 10.500V4.700a1.600 1.600 0 0 1 3.200 0v6M14.400 11V6.200a1.600 1.600 0 0 1 3.200 0V14c0 4-2 6.500-5.600 6.500-3 0-4.400-1.400-5.600-3.600L4.200 13.200c-.8-1.500 1-2.600 2.100-1.400L8 13.800" />,
  film: <path d="M4 5.500h16v13H4zM8 5.500v13M16 5.500v13M4 12h4M16 12h4" />,
} as const;
export type IconName = keyof typeof ICONS;
export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>;

/** 소리의 크기를 다섯 손가락으로. 말이 손이 되는 앱이라 소리 막대가 곧 손가락이다. level이 없으면 그대로 편 손(앱 표시) */
export function Hand({ level, label }: { level?: number; label?: string }) {
  const up = (k: number) => (level === undefined ? 1 : 0.16 + 0.84 * Math.min(1, level * k)), bar = (x: number, h: number, k: number) => { const t = h * up(k); return <rect key={x} x={x} y={29 - t} width="6.4" height={t + 7} rx="3.200" />; };
  return (
    <svg viewBox="-3.800 1 48 48" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <g fill="var(--teal)" stroke="var(--ink)" strokeWidth="0"><g transform="rotate(-42 12 36)"><rect x="8.500" y={34 - 15 * up(1.5)} width="6.800" height={15 * up(1.5) + 6} rx="3.400" /></g>{[bar(12, 17, 1.1), bar(19.4, 22, 0.85), bar(26.8, 20, 1), bar(34.2, 14, 1.3)]}<rect x="12" y="26" width="28.600" height="17" rx="7" /></g>
    </svg>
  );
}

// ── 단추와 고르기 ────────────────────────────────────────────────
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { icon?: IconName; kind?: 'main' | 'quiet' | 'warn' }
export const Btn = ({ icon, kind, className = '', children, ...rest }: BtnProps) => <button type="button" className={`btn ${kind ?? ''} ${className}`} {...rest}>{icon && <Icon name={icon} />}<span>{children}</span></button>;

export function Choice<T extends string | number>({ title, options, value, onChange, mini }: { title: string; options: readonly (readonly [label: string, value: T, swatch?: string])[]; value: T; onChange: (v: T) => void; mini?: boolean }) {
  const name = useId();
  return (
    <fieldset className={`choice ${mini ? 'mini' : ''}`}><legend>{title}</legend>
      <div className="opts">{options.map(([label, v, color]) => <label key={String(v)}><input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />{color && <span className="swatch" style={{ background: color }} />}{label}</label>)}</div>
    </fieldset>
  );
}
export const Switch = ({ title, help, value, onChange }: { title: string; help?: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="switch"><span><b>{title}</b>{help && <small>{help}</small>}</span><input type="checkbox" role="switch" checked={value} onChange={(e) => onChange(e.target.checked)} /></label>
);

export const Progress = ({ value, label }: { value: number; label: string }) => <div className="grow" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}><i style={{ width: `${Math.round(value * 100)}%` }} /></div>;

/** 아래에서 올라오는 창. 닫기 단추, Esc, 휴대폰의 뒤로 가기, 바깥 누르기로 닫힌다 */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), head = useRef<HTMLHeadingElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); head.current?.focus(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === ref.current && onClose()}>
      <header><h2 id={id} ref={head} tabIndex={-1}>{title}</h2><button type="button" className="x" aria-label="닫기" onClick={onClose}><Icon name="close" /></button></header>
      <div className="in">{children}</div>
    </dialog>
  );
}

/** 파일 고르기 단추. 휴대폰에서는 사진첩이나 카메라가 열린다 */
export function PickFile({ accept, capture, icon, kind, children, onPick, className = '' }: { accept: string; capture?: 'user'; icon: IconName; kind?: BtnProps['kind']; children: ReactNode; onPick: (f: File) => void; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return <><Btn icon={icon} kind={kind} className={className} onClick={() => ref.current!.click()}>{children}</Btn><input ref={ref} type="file" accept={accept} capture={capture} hidden aria-hidden="true" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} /></>;
}

export function download(blob: Blob, file: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); }
