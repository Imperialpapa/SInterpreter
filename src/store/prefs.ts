import { useSyncExternalStore } from 'react';
import type { AvatarName } from '../engine/stage';

export interface Prefs {
  /** 글자 크기 */ size: 1 | 1.2 | 1.45; theme: 'auto' | 'light' | 'dark';
  avatar: AvatarName; /** 아바타 뒤 배경색 */ background: string;
  /** 왼손으로 하는 모습 */ left: boolean; /** 글 창 보이기 */ captions: boolean;
  /** 재생 빠르기 */ speed: number; loop: boolean;
  /** 음성 인식기를 받겠다고 했나 */ voiceOk: boolean; /** 손동작 인식기를 받겠다고 했나 */ cameraOk: boolean;
  video: { shape: 'tall' | 'wide'; size: 720 | 1080; captions: boolean; label: boolean; background: string };
}
export const BACKGROUNDS = [['연하늘', '#d9eaf0'], ['하양', '#ffffff'], ['연노랑', '#fff0c2'], ['초록', '#00b140']] as const;
const FIRST: Prefs = { size: 1, theme: 'auto', avatar: 'woman', background: BACKGROUNDS[0][1], left: false, captions: true, speed: 1, loop: false, voiceOk: false, cameraOk: false, video: { shape: 'tall', size: 1080, captions: true, label: true, background: BACKGROUNDS[0][1] } };
const KEY = 'sueoro.prefs';
const load = (): Prefs => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return { ...FIRST, ...v, video: { ...FIRST.video, ...v.video } }; } catch { return FIRST; } };
let now = load(); const heard = new Set<() => void>();
export const getPrefs = () => now;
export function setPrefs(p: Partial<Prefs>) { now = { ...now, ...p }; try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* 저장할 수 없으면 이번에만 쓴다 */ } for (const f of heard) f(); }
export const onPrefs = (f: () => void) => { heard.add(f); return () => void heard.delete(f); };
export const usePrefs = () => useSyncExternalStore(onPrefs, getPrefs);
