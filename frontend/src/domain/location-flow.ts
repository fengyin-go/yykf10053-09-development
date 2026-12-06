/**
 * 队员定位 × 区域管控 的专项流程领域层。
 *
 * 覆盖：
 * - 手机定位授权中断（权限拒绝 / 扫码失败 / 没有可用坐标）形成「定位授权中断单」；
 * - 手工位置登记（来源固定为人工）与手机实测读数（按请求令牌隔离队员，迟到回调不串人）；
 * - 区域集合区的落区核对（区内 / 区外、可确认 / 不可确认）；
 * - 区域到场待办、分区回查凭据办理到场、到场回执保留位置实际来源；
 * - 到场后的分区回查与基于新读数发起的另一次核验。
 *
 * 状态持久化在独立的 localStorage 键里，刷新 / 重开浏览器后仍在；
 * 首次打开用本文件的场景数据播种（P07 / P08 与一号集合区、回查凭据、到场待办）。
 */

import { listRows, saveRows } from '../data/local-store'
import type { EntryRow } from '../data/types'

export type PositionSource = 'manual' | 'device' | 'scan'

export type InterruptionKind =
  | 'permission-denied'
  | 'scan-failed'
  | 'no-coordinate'
  | 'unsupported'

export type AuthStatus = 'idle' | 'requesting' | 'granted' | 'denied' | 'failed'

export interface GeoPoint {
  lng: number
  lat: number
}

/** 区域 / 集合区的警戒范围（圆形管控圈）。 */
export interface ZoneDef {
  code: string
  name: string
  level: string
  centerLng: number
  centerLat: number
  radiusMeters: number
  boundaryText: string
  /** 分区回查凭据：区域管控凭此给队员办理到场。 */
  credential: string
}

/** 一条位置读数：手工填写、手机实测或扫码解析都会落一条，来源不可改写。 */
export interface LocationReading {
  id: string
  memberId: string
  source: PositionSource
  lng: number
  lat: number
  /** 表单里原始填写文本，便于回执核对。 */
  rawLng?: string
  rawLat?: string
  accuracyMeters?: number | null
  note?: string
  scanCode?: string
  /** 发出测定时的请求令牌：回调只认这个令牌所属的队员，杜绝跨队员串回调。 */
  requestToken?: string
  requestSeq?: number
  requestedAt?: string
  createdAt: string
  receivedAt?: string
  zoneCode?: string
  insideZone?: boolean | null
  distanceMeters?: number | null
  checkLabel?: string
  confirmable?: boolean
}

/** 定位授权中断单。 */
export interface InterruptionTicket {
  ticketNo: string
  memberId: string
  kind: InterruptionKind
  reason: string
  detail: string
  at: string
  /** 中断单上固定保留的两个办理入口。 */
  entries: Array<'manual' | 'remeasure'>
  resolvedAt?: string
  resolvedReadingId?: string
}

export interface MemberFlow {
  memberId: string
  memberName: string
  /** 坐标表单当前值（每个队员一份，切换队员互不覆盖）。 */
  draftLng: string
  draftLat: string
  draftNote: string
  /** 当前表单坐标的来源意图：手工键入即 manual，手机回填即 device。 */
  formSource: PositionSource
  /** 已登记 / 被区域管控采用的位置读数。 */
  adoptedReadingId?: string
  readings: LocationReading[]
  authStatus: AuthStatus
  interruption?: InterruptionTicket | null
  /** 该队员最近一次测定请求令牌；只有最新请求的回调才回填表单。 */
  pendingToken?: string | null
  requestSeq: number
}

export interface ArrivalRecord {
  receiptNo: string
  todoId: string
  zoneCode: string
  memberId: string
  credentialUsed: string
  readingId: string
  source: PositionSource
  lng: number
  lat: number
  inside: boolean
  distanceMeters: number
  confirmable: boolean
  processedAt: string
  operator: string
  note: string
}

export interface RecheckRecord {
  id: string
  todoId: string
  zoneCode: string
  memberId: string
  readingId: string
  source: PositionSource
  lng: number
  lat: number
  inside: boolean
  distanceMeters: number
  confirmable: boolean
  credentialUsed: string
  initiatedAt: string
  conclusion: string
}

/** 位置核对结果回写到区域到场待办的最近一次快照。 */
export interface VerificationSnapshot {
  readingId: string
  source: PositionSource
  lng: number
  lat: number
  inside: boolean
  distanceMeters: number
  confirmable: boolean
  at: string
}

export interface ArrivalTodo {
  id: string
  zoneCode: string
  memberId: string
  memberName: string
  status: 'pending' | 'arrived'
  createdAt: string
  arrival?: ArrivalRecord | null
  rechecks: RecheckRecord[]
  lastVerification?: VerificationSnapshot | null
}

export interface LocationFlowState {
  version: number
  selectedMemberId: string
  seq: number
  zones: ZoneDef[]
  members: MemberFlow[]
  todos: ArrivalTodo[]
  tickets: InterruptionTicket[]
  receipts: ArrivalRecord[]
}

export const FLOW_STORAGE_KEY = 'rescue-logger:location-flow:v1'
export const FLOW_VERSION = 1
export const OPERATOR_NAME = '值班指挥员'

export const SOURCE_LABEL: Record<PositionSource, string> = {
  manual: '手工录入（人工来源）',
  device: '手机实测（设备定位）',
  scan: '扫码定位',
}

export const SOURCE_SHORT: Record<PositionSource, string> = {
  manual: '手工',
  device: '手机实测',
  scan: '扫码',
}

export const INTERRUPTION_COPY: Record<
  InterruptionKind,
  { title: string; reason: string; detail: string }
> = {
  'permission-denied': {
    title: '手机定位授权中断',
    reason: '定位权限被拒绝，未获得手机定位授权',
    detail:
      '手机浏览器 / 系统返回 PERMISSION_DENIED：队员拒绝了定位权限，设备坐标无法读取。' +
      '仍可通过「新增手工位置」登记坐标并与集合区核对；也可在恢复定位授权后点击「重新测定」。',
  },
  'scan-failed': {
    title: '扫码定位失败',
    reason: '扫码失败：未识别到有效定位二维码',
    detail:
      '扫码内容为空、无法解析或二维码已失效，没有取得可用坐标。' +
      '请改用「新增手工位置」录入，或点击「重新测定」恢复手机定位 / 重新扫码。',
  },
  'no-coordinate': {
    title: '没有可用坐标',
    reason: '定位超时或设备位置不可用，未返回有效坐标',
    detail:
      '定位请求超时（TIMEOUT）或设备返回 POSITION_UNAVAILABLE，坐标缺失或超出有效范围。' +
      '请通过「新增手工位置」补录，或在信号恢复后「重新测定」。',
  },
  unsupported: {
    title: '定位能力不可用',
    reason: '当前运行环境不支持手机定位',
    detail: '未检测到 navigator.geolocation，无法发起设备测定。请使用「新增手工位置」登记，或更换支持定位的设备后「重新测定」。',
  },
}

const BEIJING_CENTER: GeoPoint = { lng: 116.397428, lat: 39.90923 }

/** 场景种子：一号集合区 + P01~P08 队员 + P07/P08（及班组其余人）的到场待办。 */
export function createInitialFlowState(): LocationFlowState {
  const zone: ZoneDef = {
    code: 'AREA-A1',
    name: '一号集合区',
    level: '一级管控 · 集结区',
    centerLng: BEIJING_CENTER.lng,
    centerLat: BEIJING_CENTER.lat,
    radiusMeters: 2000,
    boundaryText: '以集合点 116.397428, 39.90923 为圆心、半径 2000 米的圆形警戒范围',
    credential: 'RECHECK-A1-2026',
  }

  const roster: Array<[string, string]> = [
    ['P07', '队员 P07'],
    ['P08', '队员 P08'],
    ['P01', '队员 P01'],
    ['P02', '队员 P02'],
    ['P03', '队员 P03'],
    ['P04', '队员 P04'],
    ['P05', '队员 P05'],
    ['P06', '队员 P06'],
  ]

  const members: MemberFlow[] = roster.map(([memberId, memberName]) => ({
    memberId,
    memberName,
    draftLng: '',
    draftLat: '',
    draftNote: '',
    formSource: 'manual',
    readings: [],
    authStatus: 'idle',
    interruption: null,
    pendingToken: null,
    requestSeq: 0,
    // P08 表单预置一条待核对的原值，用于验证迟到回调不会改写其他队员表单。
    ...(memberId === 'P08'
      ? { draftLng: '116.401200', draftLat: '39.910800', draftNote: 'P08 手工预填待核对' }
      : {}),
  }))

  const now = new Date('2026-12-06T08:00:00+08:00').toISOString()
  const todos: ArrivalTodo[] = roster.map(([memberId, memberName], index) => ({
    id: `TODO-${memberId}-A1`,
    zoneCode: zone.code,
    memberId,
    memberName,
    status: 'pending',
    createdAt: new Date(new Date(now).getTime() + index * 60_000).toISOString(),
    arrival: null,
    rechecks: [],
    lastVerification: null,
  }))

  return {
    version: FLOW_VERSION,
    selectedMemberId: 'P07',
    seq: 100,
    zones: [zone],
    members,
    todos,
    tickets: [],
    receipts: [],
  }
}

/* ------------------------------ 坐标与落区计算 ----------------------------- */

export function parseCoordinate(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const text = String(raw).replace(/，/g, ',').trim()
  if (!text) return null
  // 允许 "经度,纬度" 之外的杂散字符：取第一个数字形式。
  const matched = text.match(/-?\d+(?:\.\d+)?/)
  if (!matched) return null
  const value = Number(matched[0])
  return Number.isFinite(value) ? value : null
}

export function isValidLng(value: number): boolean {
  return Number.isFinite(value) && value >= -180 && value <= 180
}

export function isValidLat(value: number): boolean {
  return Number.isFinite(value) && value >= -90 && value <= 90
}

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const radius = 6371000
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)))
}

export interface ZoneCheckResult {
  inside: boolean
  distanceMeters: number
  label: '区内' | '区外'
  confirmable: boolean
  summary: string
}

export function checkPointInZone(zone: ZoneDef, point: GeoPoint): ZoneCheckResult {
  const distanceMeters = Math.round(
    haversineMeters(point, { lng: zone.centerLng, lat: zone.centerLat }),
  )
  const inside = distanceMeters <= zone.radiusMeters
  return {
    inside,
    distanceMeters,
    label: inside ? '区内' : '区外',
    confirmable: inside,
    summary: inside
      ? `落区内：距集合点约 ${distanceMeters} 米（警戒半径 ${zone.radiusMeters} 米），位置可确认`
      : `落区外：距集合点约 ${distanceMeters} 米（超出警戒半径 ${zone.radiusMeters} 米），不可确认`,
  }
}

/** 解析扫码枪 / 二维码载荷，支持 `P07,lng,lat`、`P07|lng|lat` 与 JSON。 */
export function parseScanPayload(
  payload: string,
): { memberId?: string; lng?: number; lat?: number } | null {
  const text = payload.trim()
  if (!text) return null
  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>
      const memberId = String(obj.memberId ?? obj.队员编号 ?? '').trim() || undefined
      const lng = parseCoordinate(String(obj.lng ?? obj.经度 ?? obj.经度坐标 ?? ''))
      const lat = parseCoordinate(String(obj.lat ?? obj.纬度 ?? obj.纬度坐标 ?? ''))
      return { memberId, lng: lng ?? undefined, lat: lat ?? undefined }
    } catch {
      return null
    }
  }
  const parts = text.split(/[,|;:\s]+/).filter(Boolean)
  if (parts.length >= 3) {
    const memberId = /^P\d+$/i.test(parts[0]) ? parts[0].toUpperCase() : undefined
    const lng = parseCoordinate(parts[parts.length - 2])
    const lat = parseCoordinate(parts[parts.length - 1])
    if (lng !== null && lat !== null) return { memberId, lng, lat }
  }
  return null
}

/* -------------------------------- 时间与编号 ------------------------------- */

export function nowIso(): string {
  return new Date().toISOString()
}

export function formatTime(iso?: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}:${pad(date.getSeconds())}`
}

export function formatCoord(value: number): string {
  return Number(value.toFixed(6)).toString()
}

export function nextSeq(state: LocationFlowState): number {
  state.seq += 1
  return state.seq
}

export function ticketNo(state: LocationFlowState, memberId: string): string {
  return `ZD-${memberId}-${String(nextSeq(state)).padStart(4, '0')}`
}

export function readingId(state: LocationFlowState): string {
  return `READ-${String(nextSeq(state)).padStart(5, '0')}`
}

export function recheckId(state: LocationFlowState): string {
  return `RC-NEW-${String(nextSeq(state)).padStart(4, '0')}`
}

export function receiptNo(state: LocationFlowState, memberId: string): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(
    d.getHours(),
  )}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  return `DC-${memberId}-${stamp}-${String(nextSeq(state)).padStart(3, '0')}`
}

/* --------------------------------- 持久化 --------------------------------- */

function isFlowState(value: unknown): value is LocationFlowState {
  if (!value || typeof value !== 'object') return false
  const v = value as Partial<LocationFlowState>
  return (
    v.version === FLOW_VERSION &&
    Array.isArray(v.zones) &&
    Array.isArray(v.members) &&
    Array.isArray(v.todos) &&
    Array.isArray(v.tickets) &&
    Array.isArray(v.receipts)
  )
}

export function loadFlowState(): LocationFlowState {
  const seed = createInitialFlowState()
  if (typeof window === 'undefined' || !window.localStorage) return seed
  try {
    const raw = window.localStorage.getItem(FLOW_STORAGE_KEY)
    if (!raw) {
      window.localStorage.setItem(FLOW_STORAGE_KEY, JSON.stringify(seed))
      return seed
    }
    const parsed = JSON.parse(raw) as unknown
    if (isFlowState(parsed)) {
      // 与种子合并，保证后续版本新增的队员 / 区域不丢。
      const seedIds = new Set(seed.members.map((m) => m.memberId))
      const mergedMembers = [...parsed.members]
      for (const member of seed.members) {
        if (!mergedMembers.some((m) => m.memberId === member.memberId)) mergedMembers.push(member)
      }
      const todoIds = new Set(parsed.todos.map((t) => t.id))
      const mergedTodos = [...parsed.todos]
      for (const todo of seed.todos) {
        if (!todoIds.has(todo.id)) mergedTodos.push(todo)
      }
      return {
        ...seed,
        ...parsed,
        selectedMemberId: parsed.selectedMemberId || seed.selectedMemberId,
        zones: parsed.zones.length ? parsed.zones : seed.zones,
        members: mergedMembers,
        todos: mergedTodos,
      }
    }
  } catch {
    // 损坏的数据直接回到播种态。
  }
  const fresh = createInitialFlowState()
  try {
    window.localStorage.setItem(FLOW_STORAGE_KEY, JSON.stringify(fresh))
  } catch {
    /* 存储不可用时仅保留内存态 */
  }
  return fresh
}

export function persistFlowState(state: LocationFlowState): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.setItem(FLOW_STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* 配额或隐私模式下静默降级为内存态 */
  }
}

/* ------------------------------ 通用台账镜像 ------------------------------ */
// 把专项流程里的手工 / 设备位置镜像到既有 position 模块台账，
// 让「队员定位」通用表格、导出与运营概览也能看到 P07 的实际来源坐标。
// 统一走 local-store，保证与示例种子合并、缓存与 localStorage 一致。
export function mirrorPositionReading(reading: LocationReading, zone?: ZoneDef): void {
  try {
    const rows = listRows('position')
    const numericIds = rows.map((r) => Number(r.id) || 0)
    const id = Math.max(0, ...numericIds) + 1
    const check = zone ? checkPointInZone(zone, { lng: reading.lng, lat: reading.lat }) : null
    const sourceText = SOURCE_LABEL[reading.source]
    const checkText = check ? `；区域核对：${check.label}（${check.confirmable ? '可确认' : '不可确认'}）` : ''
    const row: EntryRow = {
      id,
      status: '已确认',
      pending: false,
      abnormal: check ? !check.inside : false,
      定位编号: `POSI-${reading.memberId}-${reading.id.replace('READ-', '')}`,
      队员编号: reading.memberId,
      经度坐标: formatCoord(reading.lng),
      纬度坐标: formatCoord(reading.lat),
      负责人: OPERATOR_NAME,
      附注: `来源：${sourceText}${checkText}；读数时间 ${formatTime(reading.receivedAt ?? reading.createdAt)}`,
    }
    saveRows('position', [...rows, row])
  } catch {
    /* 镜像失败不影响专项流程 */
  }
}
