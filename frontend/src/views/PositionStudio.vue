<template>
  <section class="page position-studio" data-module="position" data-testid="position-studio">
    <header class="page-head">
      <div>
        <h2>队员定位</h2>
        <p class="page-desc">
          手机定位被拒绝、扫码失败或没有可用坐标时，凭「定位授权中断单」转手工位置登记；
          每条位置都保留实际来源（手工录入 / 手机实测 / 扫码），并与区域集合区核对。
        </p>
      </div>
      <div class="page-actions">
        <div class="tab-switch" role="tablist" aria-label="队员定位视图切换">
          <button
            type="button"
            class="btn"
            :class="{ primary: tab === 'flow' }"
            data-testid="tab-flow"
            @click="tab = 'flow'"
          >
            定位办理
          </button>
          <button
            type="button"
            class="btn"
            :class="{ primary: tab === 'ledger' }"
            data-testid="tab-ledger"
            @click="tab = 'ledger'"
          >
            定位台账
          </button>
        </div>
        <button type="button" class="btn ghost" data-testid="reset-flow" @click="handleReset">
          重置场景数据
        </button>
      </div>
    </header>

    <WorkbenchView v-if="tab === 'ledger'" module-key="position" />

    <template v-else>
      <ol class="flow-steps" data-testid="flow-steps">
        <li><span>1</span>手机授权 / 中断单</li>
        <li><span>2</span>新增手工位置或重新测定</li>
        <li><span>3</span>区域管控凭回查凭据办理到场</li>
        <li><span>4</span>分区回查 / 据新读数再核验</li>
      </ol>

      <!-- 队员切换：不同队员的表单与测定请求严格隔离 -->
      <div class="member-bar" data-testid="member-bar">
        <label class="member-select-wrap">
          <span>当前队员</span>
          <select v-model="activeId" data-testid="member-select" aria-label="选择队员">
            <option v-for="member in state.members" :key="member.memberId" :value="member.memberId">
              {{ member.memberId }}　{{ member.memberName }}
            </option>
          </select>
        </label>
        <div class="member-chips">
          <button
            v-for="member in state.members"
            :key="member.memberId"
            type="button"
            class="member-chip"
            :class="{ active: member.memberId === activeId }"
            :data-testid="`member-switch-${member.memberId}`"
            :aria-pressed="member.memberId === activeId"
            @click="activeId = member.memberId"
          >
            {{ member.memberId }}
          </button>
        </div>
        <RouterLink class="btn link-btn" to="/area" data-testid="goto-area">
          前往区域管控办理到场 →
        </RouterLink>
      </div>

      <div class="studio-grid">
        <!-- 左列：授权状态 + 中断单 + 手工登记 + 测定入口 -->
        <div class="studio-col">
          <section class="panel auth-panel" :data-auth="active.authStatus" data-testid="auth-panel">
            <div class="panel-title-row">
              <h3>手机定位授权</h3>
              <span class="status-pill" :data-status="active.authStatus" data-testid="auth-status">
                {{ authStatusText(active.authStatus) }}
              </span>
            </div>
            <p class="panel-hint">
              测定请求按「队员编号 + 请求令牌」隔离：切换到其他队员后，迟到的旧回调只会归位到原队员，
              不会改写当前队员表单。
            </p>
            <div class="action-row">
              <button
                type="button"
                class="btn primary"
                data-testid="measure-phone"
                :disabled="active.authStatus === 'requesting'"
                @click="runMeasurement"
              >
                {{ active.authStatus === 'requesting' ? '正在测定…' : '手机定位测定' }}
              </button>
              <button type="button" class="btn" data-testid="scan-entry" @click="openScan">
                扫码定位
              </button>
              <button type="button" class="btn" data-testid="focus-manual" @click="focusManual">
                填写手工位置
              </button>
            </div>
            <p v-if="geoMessage" class="inline-message" :data-kind="geoOk ? 'ok' : 'error'" data-testid="geo-message">
              {{ geoMessage }}
            </p>
          </section>

          <!-- 定位授权中断单：未获授权的空态必须说明原因，并固定保留两个入口 -->
          <section
            v-if="active.interruption"
            class="ticket-card"
            :data-kind="active.interruption.kind"
            data-testid="auth-interruption-ticket"
          >
            <div class="ticket-head">
              <span class="ticket-title">定位授权中断单</span>
              <code class="ticket-no" data-testid="interruption-ticket-no">
                {{ active.interruption.ticketNo }}
              </code>
            </div>
            <h4 class="ticket-heading">{{ interruptionCopy(active.interruption.kind).title }}</h4>
            <p class="ticket-reason" data-testid="interruption-reason">
              原因：{{ active.interruption.reason }}
            </p>
            <p class="ticket-detail">{{ active.interruption.detail }}</p>
            <div class="ticket-entries">
              <button type="button" class="btn primary" data-testid="ticket-manual" @click="focusManual">
                新增手工位置
              </button>
              <button
                type="button"
                class="btn"
                data-testid="ticket-remeasure"
                :disabled="active.authStatus === 'requesting'"
                @click="runMeasurement"
              >
                {{ active.authStatus === 'requesting' ? '重新测定中…' : '重新测定' }}
              </button>
            </div>
            <p
              v-if="active.interruption.resolvedAt"
              class="resolved-note"
              data-testid="ticket-resolved"
            >
              ✓ 已恢复手工登记：中断单关联到实际手填位置
              {{ active.interruption.resolvedReadingId }}
            </p>
          </section>

          <!-- 无中断、无读数时的说明性空态 -->
          <section
            v-else-if="!active.readings.length"
            class="empty-ticket"
            data-testid="position-empty"
          >
            <h4>尚未取得 {{ active.memberId }} 的位置坐标</h4>
            <p>
              可能原因：手机定位权限尚未授权或被拒绝、扫码失败、定位超时 / 没有可用坐标。
              此时可直接「新增手工位置」填写实际经纬度，或点击「重新测定」重试手机定位。
            </p>
            <div class="ticket-entries">
              <button type="button" class="btn primary" data-testid="empty-manual" @click="focusManual">
                新增手工位置
              </button>
              <button type="button" class="btn" data-testid="empty-remeasure" @click="runMeasurement">
                重新测定
              </button>
            </div>
          </section>

          <!-- 手工位置登记（始终可用） -->
          <form class="panel manual-card" data-testid="manual-form" @submit.prevent="submitManual">
            <div class="panel-title-row">
              <h3>手工位置登记</h3>
              <span class="source-tag source-manual" data-testid="manual-source-tag">人工来源 · 手工录入</span>
            </div>
            <p class="panel-hint">
              把区域核对关联到实际手填值：保存后该坐标即成为 {{ active.memberId }} 被采用的位置，
              区域管控可凭分区回查凭据据此办理到场。
            </p>
            <div class="manual-grid">
              <label class="lf-field">
                <span>队员编号</span>
                <input
                  :value="active.memberId"
                  data-testid="manual-member-id"
                  readonly
                  aria-label="队员编号"
                />
              </label>
              <label class="lf-field">
                <span>经度坐标（Lng）</span>
                <input
                  ref="lngInput"
                  v-model="active.draftLng"
                  data-testid="manual-lng"
                  inputmode="decimal"
                  placeholder="例如 116.397428"
                  @input="active.formSource = 'manual'"
                />
              </label>
              <label class="lf-field">
                <span>纬度坐标（Lat）</span>
                <input
                  v-model="active.draftLat"
                  data-testid="manual-lat"
                  inputmode="decimal"
                  placeholder="例如 39.909230"
                  @input="active.formSource = 'manual'"
                />
              </label>
              <label class="lf-field span-2">
                <span>位置备注</span>
                <input v-model="active.draftNote" data-testid="manual-note" placeholder="如：集合区东侧标志杆" />
              </label>
            </div>
            <div class="quick-coords">
              <span>参考坐标（一号集合区中心 116.397428, 39.90923，半径 2000 米）：</span>
              <button
                type="button"
                class="link"
                data-testid="fill-inside"
                @click="fillReference('inside')"
              >
                填入区内参考点
              </button>
              <button
                type="button"
                class="link"
                data-testid="fill-outside"
                @click="fillReference('outside')"
              >
                填入区外参考点
              </button>
            </div>
            <p v-if="manualError" class="inline-message error-text" data-testid="manual-error">{{ manualError }}</p>
            <p v-if="manualOk" class="inline-message ok-text" data-testid="manual-result">{{ manualOk }}</p>
            <div class="form-actions">
              <button type="submit" class="btn primary" data-testid="submit-manual">保存手工位置</button>
              <RouterLink class="btn" to="/area">去区域管控核验</RouterLink>
            </div>
          </form>
        </div>

        <!-- 右列：该队员的位置读数与中断单台账 -->
        <div class="studio-col">
          <section class="panel readings-panel" data-testid="readings-panel">
            <div class="panel-title-row">
              <h3>{{ active.memberId }} 的位置读数</h3>
              <span class="count-pill">{{ active.readings.length }} 条</span>
            </div>
            <p class="panel-hint">
              每条读数按到达时间保留实际来源与落区结论；迟到的设备读数也会留档，
              供到场后发起另一次核验。
            </p>
            <ul v-if="active.readings.length" class="reading-list">
              <li
                v-for="reading in [...active.readings].reverse()"
                :key="reading.id"
                class="reading-item"
                :data-testid="`reading-${reading.id}`"
                :data-source="reading.source"
              >
                <div class="reading-head">
                  <span class="source-tag" :class="`source-${reading.source}`" data-testid="reading-source">
                    {{ sourceLabel(reading.source) }}
                  </span>
                  <span class="reading-time">{{ formatTime(reading.receivedAt ?? reading.createdAt) }}</span>
                </div>
                <div class="reading-coords" data-testid="reading-coords">
                  {{ formatCoord(reading.lng) }}, {{ formatCoord(reading.lat) }}
                </div>
                <div class="reading-check">
                  <span
                    class="zone-badge"
                    :class="reading.insideZone ? 'inside' : 'outside'"
                    :data-testid="`reading-check-${reading.id}`"
                  >
                    {{ reading.checkLabel ?? '未核对' }} ·
                    {{ reading.confirmable ? '可确认' : '不可确认' }}
                    <template v-if="reading.distanceMeters !== null && reading.distanceMeters !== undefined">
                      （距集合点 {{ reading.distanceMeters }} 米）
                    </template>
                  </span>
                  <span v-if="active.adoptedReadingId === reading.id" class="adopted-flag" data-testid="adopted-flag">
                    ✓ 已采用为到场核对位置
                  </span>
                </div>
                <p v-if="reading.requestToken" class="reading-meta">
                  测定请求 {{ reading.requestSeq ?? '—' }} ｜ 令牌 {{ reading.requestToken }}
                </p>
                <p v-if="reading.note" class="reading-note">{{ reading.note }}</p>
              </li>
            </ul>
            <p v-else class="muted-empty" data-testid="readings-empty">
              暂无位置读数：可保存手工位置，或发起手机测定 / 扫码定位。
            </p>
          </section>

          <section class="panel tickets-panel" data-testid="tickets-panel">
            <div class="panel-title-row">
              <h3>中断单记录台账</h3>
              <span class="count-pill">{{ state.tickets.length }} 张</span>
            </div>
            <ul v-if="state.tickets.length" class="ticket-list">
              <li v-for="ticket in state.tickets" :key="ticket.ticketNo" :data-testid="`ticket-row-${ticket.ticketNo}`">
                <div class="ticket-list-head">
                  <code>{{ ticket.ticketNo }}</code>
                  <span class="ticket-kind" :data-kind="ticket.kind">{{ interruptionCopy(ticket.kind).title }}</span>
                  <span>{{ ticket.memberId }}</span>
                  <span class="reading-time">{{ formatTime(ticket.at) }}</span>
                </div>
                <p class="ticket-list-reason">{{ ticket.reason }}</p>
              </li>
            </ul>
            <p v-else class="muted-empty">暂无中断单。</p>
          </section>
        </div>
      </div>
    </template>

    <!-- 扫码定位弹层 -->
    <div v-if="scanOpen" class="modal-backdrop" data-testid="scan-modal" @click.self="scanOpen = false">
      <form class="modal scan-modal" @submit.prevent="submitScanCode">
        <h3>扫码定位</h3>
        <p class="panel-hint">
          支持扫码枪 / 二维码载荷：<code>P07,116.397428,39.90923</code> 或
          <code>{"memberId":"P07","lng":116.3974,"lat":39.9092}</code>。
        </p>
        <label class="create-field">
          <span>扫码内容 / 码值</span>
          <input
            v-model="scanCode"
            data-testid="scan-code"
            placeholder="粘贴或扫描定位码内容"
            autocomplete="off"
          />
        </label>
        <p v-if="scanMessage" class="inline-message" :data-kind="scanOk ? 'ok' : 'error'" data-testid="scan-message">
          {{ scanMessage }}
        </p>
        <div class="page-actions">
          <button type="button" class="btn" data-testid="scan-cancel" @click="scanOpen = false">取消</button>
          <button type="button" class="btn" data-testid="scan-start" :disabled="scanBusy" @click="startSimulatedScan">
            {{ scanBusy ? '扫码中…' : '开始扫码' }}
          </button>
          <button type="submit" class="btn primary" data-testid="scan-submit">解析码值并登记</button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'

import WorkbenchView from '@/views/WorkbenchView.vue'
import {
  INTERRUPTION_COPY,
  formatCoord,
  formatTime,
  parseScanPayload,
  type InterruptionKind,
  type PositionSource,
} from '@/domain/location-flow'
import {
  beginMeasurement,
  flowState,
  raiseInterruption,
  resetLocationFlow,
  saveManualPosition,
  saveScanPosition,
  selectMember,
} from '@/domain/location-store'
import { queryGeolocationPermission, requestDeviceMeasurement } from '@/domain/geo'

const state = flowState()
const tab = ref<'flow' | 'ledger'>('flow')
const activeId = ref(state.selectedMemberId || 'P07')
const lngInput = ref<HTMLInputElement | null>(null)

const manualError = ref('')
const manualOk = ref('')
const geoMessage = ref('')
const geoOk = ref(false)

const scanOpen = ref(false)
const scanCode = ref('')
const scanMessage = ref('')
const scanOk = ref(false)
const scanBusy = ref(false)

const active = computed(() => state.members.find((m) => m.memberId === activeId.value) ?? state.members[0])

watch(activeId, (id) => {
  selectMember(id)
  manualError.value = ''
  manualOk.value = ''
  geoMessage.value = ''
})

function authStatusText(status: string): string {
  switch (status) {
    case 'requesting':
      return '正在获取手机定位…'
    case 'granted':
      return '已取得设备坐标'
    case 'denied':
      return '权限被拒绝（中断）'
    case 'failed':
      return '定位失败（中断）'
    default:
      return '未发起测定'
  }
}

function interruptionCopy(kind: InterruptionKind) {
  return INTERRUPTION_COPY[kind] ?? INTERRUPTION_COPY['no-coordinate']
}

function sourceLabel(source: PositionSource): string {
  return source === 'manual' ? '手工录入（人工来源）' : source === 'device' ? '手机实测（设备定位）' : '扫码定位'
}

function focusManual() {
  manualError.value = ''
  void nextTick(() => {
    lngInput.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    lngInput.value?.focus()
  })
}

function fillReference(kind: 'inside' | 'outside') {
  if (kind === 'inside') {
    active.value.draftLng = '116.397428'
    active.value.draftLat = '39.909230'
  } else {
    active.value.draftLng = '116.552000'
    active.value.draftLat = '39.921000'
  }
  active.value.formSource = 'manual'
  manualError.value = ''
}

function runMeasurement() {
  const memberId = activeId.value
  manualError.value = ''
  geoMessage.value = ''
  const token = beginMeasurement(memberId)
  if (!token) return
  requestDeviceMeasurement(memberId, token)
  // 回调落库后响应式状态会更新；这里给一个即时反馈，最终结论看读数列表 / 中断单。
  geoOk.value = true
  geoMessage.value = `已向队员 ${memberId} 发出测定（请求令牌 ${token}），等待手机定位回调…`
}

function submitManual() {
  manualError.value = ''
  manualOk.value = ''
  const result = saveManualPosition({
    memberId: activeId.value,
    lngText: active.value.draftLng,
    latText: active.value.draftLat,
    note: active.value.draftNote,
  })
  if (!result.ok) {
    manualError.value = result.message
    return
  }
  manualOk.value = result.message
  geoMessage.value = ''
}

function openScan() {
  scanMessage.value = ''
  scanOk.value = true
  scanOpen.value = true
}

function startSimulatedScan() {
  scanBusy.value = true
  scanMessage.value = ''
  // 离线记录仪没有摄像头扫码链路：模拟一次扫码尝试并失败，
  // 统一进入「扫码失败」中断单，手工录入与重试入口照常保留。
  window.setTimeout(() => {
    scanBusy.value = false
    scanOpen.value = false
    raiseInterruption(activeId.value, 'scan-failed')
    geoOk.value = false
    geoMessage.value = '扫码失败：未识别到有效定位二维码，已生成定位授权中断单，可新增手工位置或重新测定。'
  }, 450)
}

function submitScanCode() {
  scanMessage.value = ''
  const parsed = parseScanPayload(scanCode.value)
  if (!parsed || parsed.lng === undefined || parsed.lat === undefined) {
    scanOk.value = false
    scanMessage.value = '扫码内容为空或无法解析出经纬度，已生成扫码失败中断单；可修改码值重试，或取消后使用「新增手工位置」。'
    raiseInterruption(activeId.value, 'scan-failed', {
      reason: '扫码失败：码值为空或无法解析出经纬度',
      detail: `扫码内容「${scanCode.value.slice(0, 80) || '空'}」未包含有效坐标。请新增手工位置，或重新扫码 / 重新测定。`,
    })
    return
  }
  const result = saveScanPosition(activeId.value, scanCode.value, parsed)
  scanOk.value = result.ok
  scanMessage.value = result.message
  if (result.ok) {
    scanCode.value = ''
  }
}

function handleReset() {
  resetLocationFlow()
  activeId.value = state.selectedMemberId || 'P07'
  manualError.value = ''
  manualOk.value = ''
  geoMessage.value = ''
}

onMounted(async () => {
  const permission = await queryGeolocationPermission()
  if (permission === 'denied') {
    raiseInterruption(activeId.value, 'permission-denied')
    geoMessage.value = `队员 ${activeId.value} 的手机定位权限已被拒绝，已生成定位授权中断单。`
    geoOk.value = false
    return
  }
  // 首次进入自动发起一次测定：授权拒绝 / 超时 / 无坐标都会落中断单；
  // 测试环境里对 navigator.geolocation 的桩接同样会被这套标准调用捕获。
  runMeasurement()
})
</script>

<style scoped>
.position-studio :deep(.page-head) {
  align-items: flex-start;
}
.tab-switch {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}
.tab-switch .btn {
  border: none;
  border-radius: 0;
  min-height: 36px;
}
.tab-switch .btn.primary {
  background: var(--brand);
  color: #fff;
}
.flow-steps {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  list-style: none;
  margin: 0 0 14px;
  padding: 0;
}
.flow-steps li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 5px 12px 5px 6px;
  font-size: 12.5px;
  color: #344e40;
}
.flow-steps li span {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--brand);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
}
.member-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 14px;
}
.member-select-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--muted);
}
.member-select-wrap select {
  padding: 7px 10px;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  font: inherit;
  min-width: 170px;
}
.member-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  flex: 1;
}
.member-chip {
  min-height: 34px;
  padding: 4px 12px;
  border: 1px solid var(--border);
  background: #f7faf8;
  border-radius: 999px;
  cursor: pointer;
  font-weight: 700;
  color: #344e40;
}
.member-chip.active {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
  box-shadow: 0 2px 8px rgb(23 88 73 / 25%);
}
.link-btn {
  text-decoration: none;
  display: inline-flex;
  align-items: center;
}
.studio-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: 14px;
  align-items: start;
}
.studio-col {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.panel,
.ticket-card,
.empty-ticket {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px;
}
.panel-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}
.panel-title-row h3 {
  margin: 0;
  font-size: 16px;
  color: #192e27;
}
.panel-hint {
  margin: 4px 0 12px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--muted);
}
.action-row,
.ticket-entries,
.form-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.form-actions {
  margin-top: 12px;
}
.status-pill,
.count-pill {
  font-size: 12px;
  border-radius: 999px;
  padding: 3px 10px;
  border: 1px solid var(--border);
  color: var(--muted);
  background: #f4f7f5;
  white-space: nowrap;
}
.status-pill[data-status='requesting'] {
  background: #fff7e6;
  border-color: #f0c36d;
  color: #9a6200;
}
.status-pill[data-status='granted'] {
  background: #e8f6ee;
  border-color: #9bd3b4;
  color: #176b43;
}
.status-pill[data-status='denied'],
.status-pill[data-status='failed'] {
  background: #fdeceb;
  border-color: #f2b4ae;
  color: #b42318;
}
.ticket-card {
  border-color: #e0a93f;
  background: linear-gradient(180deg, #fffaf0 0%, #fff 42%);
  box-shadow: 0 6px 18px rgb(176 122 20 / 10%);
}
.ticket-card[data-kind='permission-denied'] {
  border-color: #e08b83;
  background: linear-gradient(180deg, #fdf1f0 0%, #fff 45%);
}
.ticket-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.ticket-title {
  font-size: 15px;
  font-weight: 800;
  color: #8a5a00;
  letter-spacing: 0.02em;
}
.ticket-card[data-kind='permission-denied'] .ticket-title {
  color: #b42318;
}
.ticket-no {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 12.5px;
  background: #fff;
  border: 1px dashed #d8b36a;
  border-radius: 6px;
  padding: 2px 8px;
  color: #6b4a08;
}
.ticket-heading {
  margin: 10px 0 6px;
  font-size: 15px;
}
.ticket-reason {
  margin: 0 0 6px;
  font-weight: 700;
  color: #b42318;
  font-size: 13.5px;
}
.ticket-detail {
  margin: 0 0 12px;
  font-size: 12.5px;
  line-height: 1.75;
  color: #4b5563;
}
.resolved-note {
  margin: 10px 0 0;
  font-size: 12.5px;
  color: #176b43;
  background: #e8f6ee;
  border-radius: 6px;
  padding: 7px 10px;
}
.empty-ticket {
  border-style: dashed;
  border-color: #b9c8bf;
  background: #fbfdfc;
}
.empty-ticket h4 {
  margin: 0 0 6px;
}
.empty-ticket p {
  margin: 0 0 12px;
  font-size: 12.5px;
  line-height: 1.75;
  color: var(--muted);
}
.manual-card {
  border-top: 3px solid var(--brand);
}
.manual-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 12px;
}
.lf-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
}
.lf-field.span-2 {
  grid-column: span 2;
}
.lf-field input {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px 10px;
  background: #fff;
  color: #192e27;
}
.lf-field input[readonly] {
  background: #f1f5f2;
  color: #344e40;
  font-weight: 700;
}
.quick-coords {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--muted);
}
.inline-message {
  margin: 10px 0 0;
  font-size: 13px;
  line-height: 1.6;
  padding: 8px 10px;
  border-radius: 6px;
  background: #f4f7f5;
}
.inline-message.ok-text,
.inline-message[data-kind='ok'] {
  color: #176b43;
  background: #e8f6ee;
}
.inline-message.error-text,
.inline-message[data-kind='error'] {
  color: #b42318;
  background: #fdeceb;
}
.source-tag {
  display: inline-block;
  font-size: 11.5px;
  font-weight: 700;
  border-radius: 999px;
  padding: 2px 9px;
  white-space: nowrap;
}
.source-manual {
  background: #e7f0ff;
  color: #1d4ed8;
  border: 1px solid #b9d2fb;
}
.source-device {
  background: #e9f8ef;
  color: #15803d;
  border: 1px solid #a7e0c0;
}
.source-scan {
  background: #f3eefe;
  color: #6d28d9;
  border: 1px solid #d6c6f7;
}
.reading-list,
.ticket-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.reading-item {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  background: #fbfdfc;
}
.reading-item[data-source='manual'] {
  border-left: 4px solid #2f6fed;
}
.reading-item[data-source='device'] {
  border-left: 4px solid #16a34a;
}
.reading-item[data-source='scan'] {
  border-left: 4px solid #7c3aed;
}
.reading-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.reading-time {
  font-size: 11.5px;
  color: var(--muted);
  font-family: 'IBM Plex Mono', monospace;
}
.reading-coords {
  font: 600 15px/1.5 'IBM Plex Mono', monospace;
  margin: 6px 0;
}
.reading-check {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.zone-badge {
  font-size: 12px;
  font-weight: 700;
  border-radius: 6px;
  padding: 3px 8px;
}
.zone-badge.inside {
  background: #e8f6ee;
  color: #176b43;
}
.zone-badge.outside {
  background: #fdeceb;
  color: #b42318;
}
.adopted-flag {
  font-size: 11.5px;
  font-weight: 700;
  color: #8a5a00;
  background: #fff3d6;
  border: 1px solid #eccb7d;
  border-radius: 999px;
  padding: 2px 9px;
}
.reading-meta,
.reading-note {
  margin: 6px 0 0;
  font-size: 11.5px;
  color: var(--muted);
  word-break: break-all;
}
.muted-empty {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
  padding: 8px 0;
}
.ticket-list li {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
  background: #fffdf7;
}
.ticket-list-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.ticket-list-head code {
  font-family: 'IBM Plex Mono', monospace;
  color: #8a5a00;
}
.ticket-kind {
  background: #fdeceb;
  color: #b42318;
  border-radius: 999px;
  padding: 1px 8px;
  font-weight: 700;
}
.ticket-list-reason {
  margin: 5px 0 0;
  font-size: 12px;
  color: #4b5563;
}
.scan-modal {
  width: min(560px, 100%);
}
@media (max-width: 980px) {
  .studio-grid {
    grid-template-columns: 1fr;
  }
  .manual-grid {
    grid-template-columns: 1fr;
  }
  .lf-field.span-2 {
    grid-column: span 1;
  }
}
</style>
