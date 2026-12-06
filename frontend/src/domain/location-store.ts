/**
 * 定位专项流程的响应式单例与动作编排。
 * 组件只调用这里的动作，不直接改业务状态；每次变更后落 localStorage。
 */
import { reactive } from 'vue'

import { resetRows } from '@/data/local-store'
import {
  checkPointInZone,
  createInitialFlowState,
  loadFlowState,
  mirrorPositionReading,
  nextSeq,
  nowIso,
  parseCoordinate,
  persistFlowState,
  receiptNo,
  readingId,
  recheckId,
  ticketNo,
  INTERRUPTION_COPY,
  OPERATOR_NAME,
  SOURCE_LABEL,
  type ArrivalTodo,
  type InterruptionKind,
  type LocationFlowState,
  type LocationReading,
  type MemberFlow,
  type PositionSource,
  type ZoneDef,
} from './location-flow'

const state: LocationFlowState = reactive(loadFlowState()) as LocationFlowState

function commit(): void {
  persistFlowState(state)
}

export function flowState(): LocationFlowState {
  return state
}

export function getZone(zoneCode?: string): ZoneDef | undefined {
  if (zoneCode) return state.zones.find((z) => z.code === zoneCode)
  return state.zones[0]
}

export function getMember(memberId: string): MemberFlow | undefined {
  return state.members.find((m) => m.memberId === memberId)
}

export function getTodo(memberId: string, zoneCode?: string): ArrivalTodo | undefined {
  return state.todos.find(
    (t) => t.memberId === memberId && (!zoneCode || t.zoneCode === zoneCode),
  )
}

/** 某队员在某区域下的有效坐标读数（按时间正序）。 */
export function readingsFor(memberId: string, zoneCode?: string): LocationReading[] {
  const member = getMember(memberId)
  if (!member) return []
  return [...member.readings]
    .filter((r) => Number.isFinite(r.lng) && Number.isFinite(r.lat))
    .filter((r) => !zoneCode || !r.zoneCode || r.zoneCode === zoneCode)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
}

/** 当前被采用的读数：优先显式 adopted，其次最新一条有效读数。 */
export function adoptedReading(memberId: string): LocationReading | undefined {
  const member = getMember(memberId)
  if (!member) return undefined
  const adopted = member.readings.find((r) => r.id === member.adoptedReadingId)
  if (adopted) return adopted
  const valid = member.readings.filter((r) => Number.isFinite(r.lng) && Number.isFinite(r.lat))
  return valid[valid.length - 1]
}

function writeVerificationToTodo(
  todo: ArrivalTodo | undefined,
  reading: LocationReading,
  zone: ZoneDef | undefined,
): void {
  if (!todo || !zone) return
  const check = checkPointInZone(zone, { lng: reading.lng, lat: reading.lat })
  todo.lastVerification = {
    readingId: reading.id,
    source: reading.source,
    lng: reading.lng,
    lat: reading.lat,
    inside: check.inside,
    distanceMeters: check.distanceMeters,
    confirmable: check.confirmable,
    at: reading.receivedAt ?? reading.createdAt,
  }
}

/* --------------------------------- 队员切换 -------------------------------- */

export function selectMember(memberId: string): void {
  if (!getMember(memberId)) return
  state.selectedMemberId = memberId
  commit()
}

export function patchDraft(
  memberId: string,
  patch: Partial<Pick<MemberFlow, 'draftLng' | 'draftLat' | 'draftNote' | 'formSource'>>,
): void {
  const member = getMember(memberId)
  if (!member) return
  Object.assign(member, patch)
  commit()
}

/* ------------------------------- 授权中断单 -------------------------------- */

export function raiseInterruption(
  memberId: string,
  kind: InterruptionKind,
  extra?: { reason?: string; detail?: string },
): string {
  const member = getMember(memberId)
  if (!member) return ''
  const copy = INTERRUPTION_COPY[kind]
  const ticket = {
    ticketNo: ticketNo(state, memberId),
    memberId,
    kind,
    reason: extra?.reason ?? copy.reason,
    detail: extra?.detail ?? copy.detail,
    at: nowIso(),
    entries: ['manual', 'remeasure'] as Array<'manual' | 'remeasure'>,
    resolvedAt: undefined as string | undefined,
    resolvedReadingId: undefined as string | undefined,
  }
  state.tickets.unshift(ticket)
  member.interruption = ticket
  member.authStatus = kind === 'permission-denied' ? 'denied' : 'failed'
  commit()
  return ticket.ticketNo
}

/* -------------------------------- 测定请求 -------------------------------- */

/**
 * 发起一次设备测定，返回本次请求令牌。
 * 令牌绑定队员编号；迟到回调在 settleDeviceReading 里按令牌/队员归位，
 * 绝不会写到另一名队员的表单或记录上。
 */
export function beginMeasurement(memberId: string): string {
  const member = getMember(memberId)
  if (!member) return ''
  member.requestSeq += 1
  const token = `REQ-${memberId}-${member.requestSeq}-${Date.now().toString(36)}`
  member.pendingToken = token
  member.authStatus = 'requesting'
  commit()
  return token
}

export interface DeviceSettleInput {
  token: string
  lng: number
  lat: number
  accuracyMeters?: number | null
  requestedAt?: string
}

/** 设备回调成功：读数永远归属请求时绑定的队员；仅最新请求回填该队员表单。 */
export function settleDeviceReading(memberId: string, input: DeviceSettleInput): LocationReading | null {
  const member = getMember(memberId)
  const zone = getZone()
  if (!member) return null
  const check = zone ? checkPointInZone(zone, { lng: input.lng, lat: input.lat }) : null
  const reading: LocationReading = {
    id: readingId(state),
    memberId,
    source: 'device',
    lng: input.lng,
    lat: input.lat,
    rawLng: String(input.lng),
    rawLat: String(input.lat),
    accuracyMeters: input.accuracyMeters ?? null,
    requestToken: input.token,
    requestSeq: member.requestSeq,
    requestedAt: input.requestedAt,
    createdAt: nowIso(),
    receivedAt: nowIso(),
    zoneCode: zone?.code,
    insideZone: check?.inside ?? null,
    distanceMeters: check?.distanceMeters ?? null,
    checkLabel: check?.label,
    confirmable: check?.confirmable ?? false,
    note: '手机定位回调读数',
  }
  member.readings.push(reading)
  // 迟到的旧回调只要属于该队员，就作为一条新读数保留（供到场后再次核验），
  // 但只有该队员当前最新请求才回填坐标表单。
  if (member.pendingToken === input.token) {
    member.draftLng = String(input.lng)
    member.draftLat = String(input.lat)
    member.formSource = 'device'
    member.authStatus = 'granted'
  }
  const todo = getTodo(memberId)
  writeVerificationToTodo(todo, reading, zone)
  mirrorPositionReading(reading, zone)
  commit()
  return reading
}

/** 设备回调失败：映射成对应原因的授权中断单，手工与重试入口继续保留。 */
export function settleDeviceError(
  memberId: string,
  token: string,
  error: { code?: number; message?: string },
): string {
  const member = getMember(memberId)
  if (!member) return ''
  let kind: InterruptionKind = 'no-coordinate'
  if (error.code === 1) kind = 'permission-denied'
  else if (error.code === 2) kind = 'no-coordinate'
  else if (error.code === 3) kind = 'no-coordinate'
  const detail = error.message ? `设备定位错误：${error.message}。${INTERRUPTION_COPY[kind].detail}` : undefined
  const ticketNoValue = raiseInterruption(memberId, kind, { detail })
  if (member.pendingToken === token) member.authStatus = kind === 'permission-denied' ? 'denied' : 'failed'
  commit()
  return ticketNoValue
}

/* -------------------------------- 手工位置 -------------------------------- */

export interface ManualSaveInput {
  memberId: string
  lngText: string
  latText: string
  note?: string
}

export interface ManualSaveResult {
  ok: boolean
  message: string
  reading?: LocationReading
}

export function saveManualPosition(input: ManualSaveInput): ManualSaveResult {
  const member = getMember(input.memberId)
  if (!member) return { ok: false, message: `没有找到队员 ${input.memberId}` }
  const memberId = input.memberId.trim().toUpperCase()
  if (!memberId) return { ok: false, message: '请填写队员编号' }
  const lng = parseCoordinate(input.lngText)
  const lat = parseCoordinate(input.latText)
  if (lng === null || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { ok: false, message: '经度坐标无效，请输入 -180～180 之间的数字' }
  }
  if (lat === null || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { ok: false, message: '纬度坐标无效，请输入 -90～90 之间的数字' }
  }
  const zone = getZone()
  const check = zone ? checkPointInZone(zone, { lng, lat }) : null
  const reading: LocationReading = {
    id: readingId(state),
    memberId,
    source: 'manual',
    lng,
    lat,
    rawLng: input.lngText.trim(),
    rawLat: input.latText.trim(),
    note: input.note?.trim() || '指挥员手工登记位置',
    createdAt: nowIso(),
    receivedAt: nowIso(),
    zoneCode: zone?.code,
    insideZone: check?.inside ?? null,
    distanceMeters: check?.distanceMeters ?? null,
    checkLabel: check?.label,
    confirmable: check?.confirmable ?? false,
  }
  member.readings.push(reading)
  // 手工位置一旦登记即成为该队员被采用的位置；迟到设备回调不会改写它。
  member.adoptedReadingId = reading.id
  member.draftLng = String(lng)
  member.draftLat = String(lat)
  member.formSource = 'manual'
  member.authStatus = member.interruption ? member.authStatus : 'idle'
  if (member.interruption && !member.interruption.resolvedAt) {
    member.interruption.resolvedAt = nowIso()
    member.interruption.resolvedReadingId = reading.id
  }
  const ticket = state.tickets.find((t) => t.ticketNo === member.interruption?.ticketNo)
  if (ticket && !ticket.resolvedAt) {
    ticket.resolvedAt = reading.createdAt
    ticket.resolvedReadingId = reading.id
  }
  const todo = getTodo(memberId)
  writeVerificationToTodo(todo, reading, zone)
  mirrorPositionReading(reading, zone)
  commit()
  const conclusion = check ? `，区域核对${check.label}（${check.confirmable ? '可确认' : '不可确认'}）` : ''
  return {
    ok: true,
    message: `队员 ${memberId} 的手工位置已登记，来源标记为「${SOURCE_LABEL.manual}」${conclusion}`,
    reading,
  }
}

/** 扫码解析成功：作为 scan 来源读数登记并采用。 */
export function saveScanPosition(
  memberId: string,
  payload: string,
  parsed: { memberId?: string; lng?: number; lat?: number },
): ManualSaveResult {
  const targetId = (parsed.memberId || memberId).toUpperCase()
  const target = getMember(targetId)
  if (!target) return { ok: false, message: `扫码结果中的队员 ${targetId} 不在在册名单` }
  if (parsed.lng === undefined || parsed.lat === undefined) {
    raiseInterruption(targetId, 'scan-failed', {
      reason: '扫码失败：二维码中缺少有效经纬度',
      detail: `扫码内容「${payload.slice(0, 60)}」未能解析出坐标，请改用手工位置或重新扫码。`,
    })
    return { ok: false, message: '扫码内容中没有可用坐标，已生成扫码失败中断单' }
  }
  const zone = getZone()
  const check = checkPointInZone(zone!, { lng: parsed.lng, lat: parsed.lat })
  const reading: LocationReading = {
    id: readingId(state),
    memberId: targetId,
    source: 'scan',
    lng: parsed.lng,
    lat: parsed.lat,
    scanCode: payload,
    note: '扫码定位解析',
    createdAt: nowIso(),
    receivedAt: nowIso(),
    zoneCode: zone?.code,
    insideZone: check.inside,
    distanceMeters: check.distanceMeters,
    checkLabel: check.label,
    confirmable: check.confirmable,
  }
  target.readings.push(reading)
  target.adoptedReadingId = reading.id
  target.draftLng = String(parsed.lng)
  target.draftLat = String(parsed.lat)
  target.formSource = 'scan'
  writeVerificationToTodo(getTodo(targetId), reading, zone)
  mirrorPositionReading(reading, zone)
  commit()
  return { ok: true, message: `扫码位置已登记到队员 ${targetId}：${check.label}`, reading }
}

/* ------------------------------ 区域到场办理 ------------------------------ */

export interface ArrivalInput {
  todoId: string
  credential: string
  readingId: string
  note?: string
}

export interface ArrivalResult {
  ok: boolean
  message: string
}

function credentialMatches(zone: ZoneDef, entered: string): boolean {
  return entered.trim().toUpperCase() === zone.credential.trim().toUpperCase()
}

/**
 * 区域管控凭分区回查凭据给队员办理到场。
 * 采用哪条位置读数由调用方在对话框里选定（默认当前 adopted），
 * 回执冻结来源、坐标与落区结论——保留位置实际来源。
 */
export function processArrival(input: ArrivalInput): ArrivalResult {
  const todo = state.todos.find((t) => t.id === input.todoId)
  if (!todo) return { ok: false, message: '没有找到对应的区域到场待办' }
  if (todo.status === 'arrived' && todo.arrival) {
    return { ok: false, message: `队员 ${todo.memberId} 已办理到场，可在回查中核对或发起新核验` }
  }
  const zone = getZone(todo.zoneCode)
  if (!zone) return { ok: false, message: `区域 ${todo.zoneCode} 缺少警戒范围定义` }
  if (!credentialMatches(zone, input.credential)) {
    return { ok: false, message: '分区回查凭据不正确，无法办理到场（请核对分区面板上的凭据）' }
  }
  const member = getMember(todo.memberId)
  const reading = member?.readings.find((r) => r.id === input.readingId)
  if (!reading) return { ok: false, message: '请选择一条实际位置读数作为到场核对依据' }
  const check = checkPointInZone(zone, { lng: reading.lng, lat: reading.lat })
  const record = {
    receiptNo: receiptNo(state, todo.memberId),
    todoId: todo.id,
    zoneCode: zone.code,
    memberId: todo.memberId,
    credentialUsed: input.credential.trim(),
    readingId: reading.id,
    source: reading.source as PositionSource,
    lng: reading.lng,
    lat: reading.lat,
    inside: check.inside,
    distanceMeters: check.distanceMeters,
    confirmable: check.confirmable,
    processedAt: nowIso(),
    operator: OPERATOR_NAME,
    note: input.note?.trim() || '',
  }
  todo.status = 'arrived'
  todo.arrival = record
  state.receipts.unshift(record)
  todo.lastVerification = {
    readingId: reading.id,
    source: reading.source,
    lng: reading.lng,
    lat: reading.lat,
    inside: check.inside,
    distanceMeters: check.distanceMeters,
    confirmable: check.confirmable,
    at: record.processedAt,
  }
  commit()
  const sourceText = SOURCE_LABEL[reading.source]
  return {
    ok: true,
    message:
      `队员 ${todo.memberId} 到场已办理，回执 ${record.receiptNo}：采用${sourceText}，` +
      `核对结论${check.label}（${check.confirmable ? '可确认' : '不可确认'}）。`,
  }
}

/** 到场后的分区回查：只读说明当时采用的是手工还是手机实测。 */
export function reviewArrival(todoId: string): ArrivalTodo | undefined {
  return state.todos.find((t) => t.id === todoId)
}

export interface RecheckInput {
  todoId: string
  readingId: string
  credential: string
}

/** 据新读数发起另一次核验（不改变已办理的到场结论，只追加复核记录）。 */
export function createRecheck(input: RecheckInput): ArrivalResult & { conclusion?: string } {
  const todo = state.todos.find((t) => t.id === input.todoId)
  if (!todo) return { ok: false, message: '没有找到对应的区域到场待办' }
  const zone = getZone(todo.zoneCode)
  if (!zone) return { ok: false, message: '区域定义缺失' }
  if (!credentialMatches(zone, input.credential)) {
    return { ok: false, message: '分区回查凭据不正确，无法发起核验' }
  }
  const reading = getMember(todo.memberId)?.readings.find((r) => r.id === input.readingId)
  if (!reading) return { ok: false, message: '请选择要据以核验的新读数' }
  const check = checkPointInZone(zone, { lng: reading.lng, lat: reading.lat })
  const conclusion = check.confirmable
    ? `复核通过：${SOURCE_LABEL[reading.source]}坐标${check.label}，距集合点约 ${check.distanceMeters} 米，可确认。`
    : `复核异常：${SOURCE_LABEL[reading.source]}坐标${check.label}，距集合点约 ${check.distanceMeters} 米，超出警戒范围，不可确认，需人工复核。`
  todo.rechecks.push({
    id: recheckId(state),
    todoId: todo.id,
    zoneCode: zone.code,
    memberId: todo.memberId,
    readingId: reading.id,
    source: reading.source,
    lng: reading.lng,
    lat: reading.lat,
    inside: check.inside,
    distanceMeters: check.distanceMeters,
    confirmable: check.confirmable,
    credentialUsed: input.credential.trim(),
    initiatedAt: nowIso(),
    conclusion,
  })
  // 新读数的核对结果同步回写待办的最近核对快照（但不改写已冻结的到场回执）。
  writeVerificationToTodo(todo, reading, zone)
  commit()
  return { ok: true, message: `已据新读数发起另一次核验：${conclusion}`, conclusion }
}

/* --------------------------------- 重置 ---------------------------------- */

export function resetLocationFlow(): void {
  const fresh = createInitialFlowState()
  // 原地替换 reactive 集合内容，保持单例引用。
  state.version = fresh.version
  state.selectedMemberId = fresh.selectedMemberId
  state.seq = fresh.seq
  state.zones.splice(0, state.zones.length, ...fresh.zones)
  state.members.splice(0, state.members.length, ...fresh.members)
  state.todos.splice(0, state.todos.length, ...fresh.todos)
  state.tickets.splice(0, state.tickets.length, ...fresh.tickets)
  state.receipts.splice(0, state.receipts.length, ...fresh.receipts)
  // 同步把镜像到通用台账的位置 / 区域示例数据恢复为种子。
  try {
    resetRows('position')
    resetRows('area')
  } catch {
    /* 台账重置失败不影响专项状态 */
  }
  commit()
}

// 供仓外验收脚本 / 控制台直接核对状态（只读快照）。
if (typeof window !== 'undefined') {
  ;(window as unknown as { __RESCUE_LOCATION_FLOW__?: unknown }).__RESCUE_LOCATION_FLOW__ = {
    getState: () => JSON.parse(JSON.stringify(state)) as LocationFlowState,
    reset: resetLocationFlow,
    nextSeq,
  }
}
