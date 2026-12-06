<template>
  <section class="page area-control" data-module="area" data-testid="area-control">
    <header class="page-head">
      <div>
        <h2>区域管控</h2>
        <p class="page-desc">
          指挥员凭「分区回查凭据」为队员办理集合区到场：位置核对结果回写区域到场待办，
          回执保留位置实际来源（手工录入 / 手机实测）；到场后可分区回查，并能据新读数发起另一次核验。
        </p>
      </div>
      <div class="page-actions">
        <div class="tab-switch" role="tablist" aria-label="区域管控视图切换">
          <button type="button" class="btn" :class="{ primary: tab === 'control' }" data-testid="tab-control" @click="tab = 'control'">
            到场管控
          </button>
          <button type="button" class="btn" :class="{ primary: tab === 'ledger' }" data-testid="tab-area-ledger" @click="tab = 'ledger'">
            区域台账
          </button>
        </div>
        <button type="button" class="btn ghost" data-testid="reset-area-flow" @click="handleReset">重置场景数据</button>
      </div>
    </header>

    <WorkbenchView v-if="tab === 'ledger'" module-key="area" />

    <template v-else>
      <div class="stat-row" data-testid="area-stats">
        <article class="stat-card">
          <span class="stat-label">区域到场待办</span>
          <strong class="stat-value" data-testid="stat-pending">{{ pendingCount }}</strong>
        </article>
        <article class="stat-card">
          <span class="stat-label">已办理到场</span>
          <strong class="stat-value" data-testid="stat-arrived">{{ arrivedCount }}</strong>
        </article>
        <article class="stat-card">
          <span class="stat-label">手工来源回执</span>
          <strong class="stat-value" data-testid="stat-manual">{{ manualArrivalCount }}</strong>
        </article>
        <article class="stat-card">
          <span class="stat-label">手机实测来源回执</span>
          <strong class="stat-value" data-testid="stat-device">{{ deviceArrivalCount }}</strong>
        </article>
      </div>

      <p v-if="notice" class="area-notice" :data-kind="notice.ok ? 'ok' : 'error'" data-testid="area-notice">
        {{ notice.text }}
      </p>

      <!-- 分区 / 集合区与回查凭据 -->
      <section v-for="zone in state.zones" :key="zone.code" class="zone-panel" :data-testid="`zone-panel-${zone.code}`">
        <div class="zone-main">
          <div class="zone-title-row">
            <h3>{{ zone.name }} <code class="zone-code">{{ zone.code }}</code></h3>
            <span class="zone-level">{{ zone.level }}</span>
          </div>
          <p class="zone-boundary">警戒范围：{{ zone.boundaryText }}</p>
        </div>
        <div class="credential-box">
          <span class="credential-label">分区回查凭据</span>
          <code class="credential-value" data-testid="zone-credential">{{ zone.credential }}</code>
          <button type="button" class="btn" data-testid="copy-credential" @click="copyCredential(zone)">
            {{ copiedZone === zone.code ? '已复制' : '复制凭据' }}
          </button>
          <p class="credential-hint">办理到场 / 发起核验时需输入该凭据；凭据按分区发放，回执会记录实际使用值。</p>
        </div>
      </section>

      <div class="todo-head-row">
        <h3>区域到场待办</h3>
        <RouterLink class="link" to="/position" data-testid="goto-position">← 去队员定位登记 / 测定</RouterLink>
      </div>

      <div class="todo-list">
        <article
          v-for="todo in state.todos"
          :key="todo.id"
          class="todo-card"
          :data-testid="`arrival-todo-${todo.memberId}`"
          :data-status="todo.status"
        >
          <header class="todo-card-head">
            <div class="todo-who">
              <span class="member-id-badge" data-testid="todo-member-id">{{ todo.memberId }}</span>
              <div>
                <strong>{{ todo.memberName }}</strong>
                <span class="todo-zone">{{ zoneName(todo.zoneCode) }}（{{ todo.zoneCode }}）</span>
              </div>
            </div>
            <span class="todo-status" :data-status="todo.status" data-testid="todo-status">
              {{ todo.status === 'arrived' ? '已到场' : '待到场' }}
            </span>
          </header>

          <!-- 位置核对：采用哪项位置、来源、是否可确认 -->
          <section class="verify-block" data-testid="verify-block">
            <template v-if="adopted(todo.memberId)">
              <div
                class="adopted-position"
                :data-testid="`adopted-position-${todo.memberId}`"
                :data-source="adopted(todo.memberId)!.source"
              >
                <div class="adopted-title">
                  <span>到场核对采用位置</span>
                  <span class="source-tag" :class="`source-${adopted(todo.memberId)!.source}`" data-testid="adopted-source">
                    {{ sourceLabel(adopted(todo.memberId)!.source) }}
                  </span>
                </div>
                <div class="adopted-coords" data-testid="adopted-coords">
                  {{ formatCoord(adopted(todo.memberId)!.lng) }}, {{ formatCoord(adopted(todo.memberId)!.lat) }}
                </div>
                <div class="adopted-check">
                  <span
                    class="zone-badge"
                    :class="checkOf(todo.memberId, adopted(todo.memberId)!.id).inside ? 'inside' : 'outside'"
                    data-testid="adopted-check"
                  >
                    {{ checkOf(todo.memberId, adopted(todo.memberId)!.id).label }} ·
                    {{ checkOf(todo.memberId, adopted(todo.memberId)!.id).confirmable ? '可确认' : '不可确认' }}
                    （距集合点 {{ checkOf(todo.memberId, adopted(todo.memberId)!.id).distanceMeters }} 米）
                  </span>
                  <span class="reading-time">{{ formatTime(adopted(todo.memberId)!.receivedAt ?? adopted(todo.memberId)!.createdAt) }}</span>
                </div>
              </div>

              <details class="all-readings" data-testid="all-readings">
                <summary>该队员全部位置读数（{{ readingsOf(todo.memberId).length }} 条，含迟到设备读数）</summary>
                <ul class="mini-reading-list">
                  <li v-for="reading in readingsOf(todo.memberId)" :key="reading.id" :data-testid="`todo-reading-${reading.id}`">
                    <span class="source-tag" :class="`source-${reading.source}`">{{ sourceShort(reading.source) }}</span>
                    <code>{{ formatCoord(reading.lng) }}, {{ formatCoord(reading.lat) }}</code>
                    <span class="zone-badge" :class="checkOf(todo.memberId, reading.id).inside ? 'inside' : 'outside'">
                      {{ checkOf(todo.memberId, reading.id).label }}/{{ checkOf(todo.memberId, reading.id).confirmable ? '可确认' : '不可确认' }}
                    </span>
                    <span class="reading-time">{{ formatTime(reading.receivedAt ?? reading.createdAt) }}</span>
                    <button
                      v-if="todo.status === 'arrived'"
                      type="button"
                      class="link"
                      :data-testid="`recheck-reading-${reading.id}`"
                      @click="openRecheck(todo, reading.id)"
                    >
                      据此发起核验
                    </button>
                  </li>
                </ul>
              </details>
            </template>
            <p v-else class="muted-empty" data-testid="todo-no-position">
              该队员还没有可核对的位置：请先到「队员定位」新增手工位置，或完成手机测定。
              <RouterLink class="link" to="/position">去登记</RouterLink>
            </p>

            <p v-if="todo.lastVerification" class="writeback-line" data-testid="todo-verification">
              核对结果已回写待办：{{ sourceShort(todo.lastVerification.source) }}坐标
              {{ todo.lastVerification.inside ? '落区内·可确认' : '落区外·不可确认' }}
              （{{ formatTime(todo.lastVerification.at) }}）
            </p>
          </section>

          <!-- 待办理：凭据 + 选择实际位置 -->
          <div v-if="todo.status === 'pending'" class="todo-actions">
            <button
              type="button"
              class="btn primary"
              :data-testid="`arrive-${todo.memberId}`"
              :disabled="!readingsOf(todo.memberId).length"
              @click="openArrival(todo)"
            >
              办理到场
            </button>
            <span v-if="!readingsOf(todo.memberId).length" class="action-hint">缺少位置坐标，暂不能办理</span>
          </div>

          <!-- 已办理：回执 + 回查 + 新核验 -->
          <div v-if="todo.status === 'arrived' && todo.arrival" class="receipt-block" data-testid="arrival-receipt">
            <div class="receipt-head">
              <span class="receipt-title">到场回执</span>
              <code class="receipt-no" data-testid="receipt-no">{{ todo.arrival.receiptNo }}</code>
            </div>
            <dl class="receipt-grid">
              <div>
                <dt>位置实际来源</dt>
                <dd>
                  <span class="source-tag" :class="`source-${todo.arrival.source}`" data-testid="arrival-source">
                    {{ sourceLabel(todo.arrival.source) }}
                  </span>
                </dd>
              </div>
              <div>
                <dt>采用坐标</dt>
                <dd data-testid="arrival-coords">{{ formatCoord(todo.arrival.lng) }}, {{ formatCoord(todo.arrival.lat) }}</dd>
              </div>
              <div>
                <dt>区域核对结论</dt>
                <dd>
                  <span class="zone-badge" :class="todo.arrival.inside ? 'inside' : 'outside'" data-testid="arrival-result">
                    {{ todo.arrival.inside ? '区内' : '区外' }} · {{ todo.arrival.confirmable ? '可确认' : '不可确认' }}
                    （{{ todo.arrival.distanceMeters }} 米）
                  </span>
                </dd>
              </div>
              <div>
                <dt>办理时间 / 操作员</dt>
                <dd>{{ formatTime(todo.arrival.processedAt) }} ｜ {{ todo.arrival.operator }}</dd>
              </div>
              <div>
                <dt>回查凭据</dt>
                <dd><code>{{ todo.arrival.credentialUsed }}</code></dd>
              </div>
            </dl>
            <div class="receipt-actions">
              <button type="button" class="btn" :data-testid="`review-${todo.memberId}`" @click="openReview(todo)">
                分区回查
              </button>
              <button
                type="button"
                class="btn primary"
                :data-testid="`recheck-${todo.memberId}`"
                @click="openLatestRecheck(todo)"
              >
                据新读数发起另一次核验
              </button>
            </div>
            <ul v-if="todo.rechecks.length" class="recheck-list" data-testid="recheck-list">
              <li v-for="record in todo.rechecks" :key="record.id" :data-testid="`recheck-record-${record.id}`">
                <div class="recheck-head">
                  <span class="source-tag" :class="`source-${record.source}`">{{ sourceLabel(record.source) }}</span>
                  <span class="reading-time">{{ formatTime(record.initiatedAt) }}</span>
                </div>
                <p class="recheck-conclusion" :data-ok="record.confirmable">{{ record.conclusion }}</p>
              </li>
            </ul>
          </div>
        </article>
      </div>
    </template>

    <!-- 办理到场对话框：输入分区回查凭据 + 选定实际位置 -->
    <div v-if="arrivalDialog" class="modal-backdrop" data-testid="arrival-modal" @click.self="arrivalDialog = null">
      <form class="modal arrival-modal" @submit.prevent="confirmArrival">
        <h3>办理到场 · {{ arrivalDialog.memberId }}</h3>
        <p class="panel-hint">
          区域 {{ arrivalDialog.zoneCode }}（{{ zoneName(arrivalDialog.zoneCode) }}）。
          请输入分区回查凭据，并选择本次到场核对实际采用的位置读数。
        </p>
        <label class="create-field">
          <span>分区回查凭据</span>
          <input
            v-model="arrivalDialog.credential"
            :data-testid="`arrival-credential-${arrivalDialog.memberId}`"
            autocomplete="off"
            placeholder="输入分区回查凭据"
          />
        </label>
        <fieldset class="reading-picker">
          <legend>采用哪项位置（来源与落区结论）</legend>
          <label
            v-for="reading in readingsOf(arrivalDialog.memberId)"
            :key="reading.id"
            class="reading-option"
            :class="{ selected: arrivalDialog.readingId === reading.id }"
          >
            <input
              type="radio"
              :value="reading.id"
              v-model="arrivalDialog.readingId"
              :data-testid="`arrival-reading-option-${reading.id}`"
            />
            <span class="option-body">
              <span class="option-head">
                <span class="source-tag" :class="`source-${reading.source}`">{{ sourceLabel(reading.source) }}</span>
                <code>{{ formatCoord(reading.lng) }}, {{ formatCoord(reading.lat) }}</code>
                <span class="zone-badge" :class="checkOf(arrivalDialog.memberId, reading.id).inside ? 'inside' : 'outside'">
                  {{ checkOf(arrivalDialog.memberId, reading.id).label }} ·
                  {{ checkOf(arrivalDialog.memberId, reading.id).confirmable ? '可确认' : '不可确认' }}
                </span>
              </span>
              <span class="reading-time">{{ formatTime(reading.receivedAt ?? reading.createdAt) }} · {{ reading.note ?? '位置读数' }}</span>
            </span>
          </label>
          <p v-if="!readingsOf(arrivalDialog.memberId).length" class="error-text">
            该队员暂无位置读数，请先到队员定位完成手工登记或测定。
          </p>
        </fieldset>
        <p v-if="arrivalDialog.error" class="inline-message error-text" :data-testid="`arrival-error-${arrivalDialog.memberId}`">
          {{ arrivalDialog.error }}
        </p>
        <div class="page-actions">
          <button type="button" class="btn" data-testid="arrival-cancel" @click="arrivalDialog = null">取消</button>
          <button type="submit" class="btn primary" :data-testid="`confirm-arrival-${arrivalDialog.memberId}`">
            确认办理到场
          </button>
        </div>
      </form>
    </div>

    <!-- 分区回查对话框：说明当时采用手工还是手机实测 -->
    <div v-if="reviewTodo" class="modal-backdrop" data-testid="review-modal" @click.self="reviewTodo = null">
      <div class="modal review-modal" role="dialog" aria-label="分区回查">
        <h3>分区回查 · {{ reviewTodo.memberId }}</h3>
        <template v-if="reviewTodo.arrival">
          <p class="review-lead" data-testid="review-source-statement">
            本次到场于 {{ formatTime(reviewTodo.arrival.processedAt) }} 办理，
            <strong>采用的是{{ sourceLabel(reviewTodo.arrival.source) }}</strong>
            位置（{{ reviewTodo.arrival.source === 'manual' ? '人工来源' : '设备来源' }}），
            坐标 {{ formatCoord(reviewTodo.arrival.lng) }}, {{ formatCoord(reviewTodo.arrival.lat) }}，
            区域核对{{ reviewTodo.arrival.inside ? '落区内，可确认' : '落区外，不可确认' }}。
          </p>
          <dl class="receipt-grid">
            <div><dt>回执编号</dt><dd><code>{{ reviewTodo.arrival.receiptNo }}</code></dd></div>
            <div><dt>区域</dt><dd>{{ reviewTodo.arrival.zoneCode }}</dd></div>
            <div><dt>使用凭据</dt><dd><code>{{ reviewTodo.arrival.credentialUsed }}</code></dd></div>
            <div><dt>操作员</dt><dd>{{ reviewTodo.arrival.operator }}</dd></div>
          </dl>
          <p v-if="reviewTodo.rechecks.length" class="review-recheck-title">到场后的另一次核验：</p>
          <ul class="recheck-list">
            <li v-for="record in reviewTodo.rechecks" :key="record.id">
              <span class="source-tag" :class="`source-${record.source}`">{{ sourceLabel(record.source) }}</span>
              <p class="recheck-conclusion" :data-ok="record.confirmable">{{ record.conclusion }}</p>
            </li>
          </ul>
        </template>
        <p v-else class="muted-empty">该队员尚未办理到场，没有可回查的回执。</p>
        <div class="page-actions">
          <button type="button" class="btn primary" data-testid="review-close" @click="reviewTodo = null">关闭回查</button>
        </div>
      </div>
    </div>

    <!-- 据新读数发起另一次核验 -->
    <div v-if="recheckDialog" class="modal-backdrop" data-testid="recheck-modal" @click.self="recheckDialog = null">
      <form class="modal" @submit.prevent="confirmRecheck">
        <h3>发起另一次核验 · {{ recheckDialog.memberId }}</h3>
        <p class="panel-hint">
          选择到场后到达的新读数（如迟到的手机实测），核验结果追加到待办，不覆盖已冻结的到场回执。
        </p>
        <label class="create-field">
          <span>分区回查凭据</span>
          <input
            v-model="recheckDialog.credential"
            :data-testid="`recheck-credential-${recheckDialog.memberId}`"
            autocomplete="off"
          />
        </label>
        <fieldset class="reading-picker">
          <legend>据以核验的新读数</legend>
          <label
            v-for="reading in readingsOf(recheckDialog.memberId)"
            :key="reading.id"
            class="reading-option"
            :class="{ selected: recheckDialog.readingId === reading.id }"
          >
            <input type="radio" :value="reading.id" v-model="recheckDialog.readingId" />
            <span class="option-body">
              <span class="option-head">
                <span class="source-tag" :class="`source-${reading.source}`">{{ sourceLabel(reading.source) }}</span>
                <code>{{ formatCoord(reading.lng) }}, {{ formatCoord(reading.lat) }}</code>
                <span class="zone-badge" :class="checkOf(recheckDialog.memberId, reading.id).inside ? 'inside' : 'outside'">
                  {{ checkOf(recheckDialog.memberId, reading.id).label }}
                </span>
              </span>
            </span>
          </label>
        </fieldset>
        <p v-if="recheckDialog.error" class="inline-message error-text" :data-testid="`recheck-error-${recheckDialog.memberId}`">
          {{ recheckDialog.error }}
        </p>
        <div class="page-actions">
          <button type="button" class="btn" @click="recheckDialog = null">取消</button>
          <button type="submit" class="btn primary" :data-testid="`confirm-recheck-${recheckDialog.memberId}`">
            发起核验
          </button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import WorkbenchView from '@/views/WorkbenchView.vue'
import {
  checkPointInZone,
  formatCoord,
  formatTime,
  SOURCE_LABEL,
  SOURCE_SHORT,
  type ArrivalTodo,
  type ZoneDef,
} from '@/domain/location-flow'
import {
  adoptedReading,
  createRecheck,
  flowState,
  processArrival,
  resetLocationFlow,
  readingsFor,
} from '@/domain/location-store'

const state = flowState()
const tab = ref<'control' | 'ledger'>('control')
const notice = ref<{ ok: boolean; text: string } | null>(null)
const copiedZone = ref('')

interface ArrivalDialogState {
  todoId: string
  memberId: string
  zoneCode: string
  credential: string
  readingId: string
  error: string
}
interface RecheckDialogState {
  todoId: string
  memberId: string
  credential: string
  readingId: string
  error: string
}

const arrivalDialog = ref<ArrivalDialogState | null>(null)
const reviewTodo = ref<ArrivalTodo | null>(null)
const recheckDialog = ref<RecheckDialogState | null>(null)

const pendingCount = computed(() => state.todos.filter((t) => t.status === 'pending').length)
const arrivedCount = computed(() => state.todos.filter((t) => t.status === 'arrived').length)
const manualArrivalCount = computed(() => state.todos.filter((t) => t.arrival?.source === 'manual').length)
const deviceArrivalCount = computed(
  () => state.todos.filter((t) => t.arrival?.source === 'device' || t.arrival?.source === 'scan').length,
)

function zoneOf(zoneCode: string): ZoneDef | undefined {
  return state.zones.find((z) => z.code === zoneCode) ?? state.zones[0]
}
function zoneName(zoneCode: string): string {
  return zoneOf(zoneCode)?.name ?? zoneCode
}
function readingsOf(memberId: string) {
  return readingsFor(memberId)
}
function adopted(memberId: string) {
  return adoptedReading(memberId)
}
function checkOf(memberId: string, readingId: string) {
  const reading = readingsOf(memberId).find((r) => r.id === readingId)
  const zone = state.zones[0]
  if (!reading || !zone) {
    return { inside: false, distanceMeters: 0, label: '未核对' as const, confirmable: false }
  }
  // 优先使用读数落库时的核对结果，保证与当时来源一致。
  if (reading.insideZone !== null && reading.insideZone !== undefined && reading.checkLabel) {
    return {
      inside: reading.insideZone,
      distanceMeters: reading.distanceMeters ?? 0,
      label: reading.checkLabel,
      confirmable: Boolean(reading.confirmable),
    }
  }
  return checkPointInZone(zone, { lng: reading.lng, lat: reading.lat })
}
function sourceLabel(source: string): string {
  return SOURCE_LABEL[source as keyof typeof SOURCE_LABEL] ?? source
}
function sourceShort(source: string): string {
  return SOURCE_SHORT[source as keyof typeof SOURCE_SHORT] ?? source
}

function showNotice(ok: boolean, text: string) {
  notice.value = { ok, text }
}

async function copyCredential(zone: ZoneDef) {
  try {
    await navigator.clipboard.writeText(zone.credential)
    copiedZone.value = zone.code
    window.setTimeout(() => {
      if (copiedZone.value === zone.code) copiedZone.value = ''
    }, 1600)
  } catch {
    showNotice(false, `凭据：${zone.credential}（当前环境不支持剪贴板，请手动复制）`)
  }
}

function openArrival(todo: ArrivalTodo) {
  const readings = readingsOf(todo.memberId)
  const adopted = adoptedReading(todo.memberId)
  const zone = zoneOf(todo.zoneCode)
  arrivalDialog.value = {
    todoId: todo.id,
    memberId: todo.memberId,
    zoneCode: todo.zoneCode,
    credential: zone?.credential ?? '',
    readingId: adopted?.id ?? readings[readings.length - 1]?.id ?? '',
    error: '',
  }
}

function confirmArrival() {
  const dialog = arrivalDialog.value
  if (!dialog) return
  const result = processArrival({
    todoId: dialog.todoId,
    credential: dialog.credential,
    readingId: dialog.readingId,
  })
  if (!result.ok) {
    dialog.error = result.message
    showNotice(false, result.message)
    return
  }
  arrivalDialog.value = null
  showNotice(true, result.message)
}

function openReview(todo: ArrivalTodo) {
  // 直接引用响应式待办，回查内容随状态刷新。
  reviewTodo.value = state.todos.find((t) => t.id === todo.id) ?? todo
}

function openLatestRecheck(todo: ArrivalTodo) {
  const readings = readingsOf(todo.memberId)
  const newReading =
    [...readings].reverse().find((r) => r.id !== todo.arrival?.readingId) ?? readings[readings.length - 1]
  const zone = zoneOf(todo.zoneCode)
  recheckDialog.value = {
    todoId: todo.id,
    memberId: todo.memberId,
    credential: zone?.credential ?? '',
    readingId: newReading?.id ?? '',
    error: '',
  }
}

function openRecheck(todo: ArrivalTodo, readingId: string) {
  const zone = zoneOf(todo.zoneCode)
  recheckDialog.value = {
    todoId: todo.id,
    memberId: todo.memberId,
    credential: zone?.credential ?? '',
    readingId,
    error: '',
  }
}

function confirmRecheck() {
  const dialog = recheckDialog.value
  if (!dialog) return
  const result = createRecheck({
    todoId: dialog.todoId,
    readingId: dialog.readingId,
    credential: dialog.credential,
  })
  if (!result.ok) {
    dialog.error = result.message
    showNotice(false, result.message)
    return
  }
  recheckDialog.value = null
  showNotice(true, result.message)
}

function handleReset() {
  resetLocationFlow()
  arrivalDialog.value = null
  recheckDialog.value = null
  reviewTodo.value = null
  notice.value = null
}
</script>

<style scoped>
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
.area-notice {
  margin: 0 0 12px;
  padding: 10px 14px;
  border-radius: 8px;
  font-size: 13.5px;
  line-height: 1.6;
}
.area-notice[data-kind='ok'] {
  background: #e8f6ee;
  border: 1px solid #9bd3b4;
  color: #176b43;
}
.area-notice[data-kind='error'] {
  background: #fdeceb;
  border: 1px solid #f2b4ae;
  color: #b42318;
}
.zone-panel {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(260px, 0.6fr);
  gap: 16px;
  background: linear-gradient(135deg, #173c32 0%, #254d40 100%);
  color: #eaf3ee;
  border-radius: 14px;
  padding: 18px 20px;
  margin-bottom: 18px;
}
.zone-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.zone-title-row h3 {
  margin: 0;
  font-size: 19px;
}
.zone-code {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 12.5px;
  background: rgb(255 255 255 / 12%);
  border: 1px solid rgb(255 255 255 / 25%);
  border-radius: 6px;
  padding: 2px 8px;
}
.zone-level {
  background: #dce9cc;
  color: #163e32;
  border-radius: 999px;
  padding: 2px 12px;
  font-size: 12px;
  font-weight: 700;
}
.zone-boundary {
  margin: 10px 0 0;
  font-size: 13px;
  line-height: 1.8;
  color: #cfe0d7;
}
.credential-box {
  background: rgb(255 255 255 / 10%);
  border: 1px dashed rgb(255 255 255 / 35%);
  border-radius: 10px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.credential-label {
  font-size: 12px;
  color: #b9d2c6;
  letter-spacing: 0.08em;
}
.credential-value {
  font: 700 18px/1.4 'IBM Plex Mono', monospace;
  color: #ffe9a8;
  background: rgb(0 0 0 / 22%);
  border-radius: 6px;
  padding: 4px 10px;
  word-break: break-all;
}
.credential-box .btn {
  min-height: 32px;
  padding: 4px 12px;
  font-size: 12.5px;
  background: #fff;
  color: #173c32;
  border-color: #fff;
}
.credential-hint {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: #b9d2c6;
}
.todo-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 6px 0 12px;
}
.todo-head-row h3 {
  margin: 0;
  font-size: 18px;
}
.todo-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.todo-card {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 16px 18px;
  box-shadow: 0 2px 10px rgb(23 60 50 / 5%);
}
.todo-card[data-status='arrived'] {
  border-left: 5px solid #22c55e;
}
.todo-card[data-status='pending'] {
  border-left: 5px solid #e0a93f;
}
.todo-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.todo-who {
  display: flex;
  align-items: center;
  gap: 12px;
}
.member-id-badge {
  display: inline-grid;
  place-items: center;
  min-width: 52px;
  height: 40px;
  padding: 0 10px;
  border-radius: 10px;
  background: #173c32;
  color: #fff;
  font: 800 18px/1 'IBM Plex Mono', monospace;
}
.todo-who strong {
  display: block;
  font-size: 15px;
}
.todo-zone {
  font-size: 12px;
  color: var(--muted);
}
.todo-status {
  font-size: 12.5px;
  font-weight: 700;
  border-radius: 999px;
  padding: 4px 14px;
}
.todo-status[data-status='pending'] {
  background: #fff3d6;
  color: #8a5a00;
  border: 1px solid #eccb7d;
}
.todo-status[data-status='arrived'] {
  background: #e8f6ee;
  color: #176b43;
  border: 1px solid #9bd3b4;
}
.verify-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.adopted-position {
  border: 1px solid #b9d2fb;
  background: #f5f9ff;
  border-radius: 10px;
  padding: 12px 14px;
}
.adopted-position[data-source='manual'] {
  border-color: #b9d2fb;
  background: #f4f8ff;
}
.adopted-position[data-source='device'] {
  border-color: #9bd3b4;
  background: #f2fbf6;
}
.adopted-position[data-source='scan'] {
  border-color: #d6c6f7;
  background: #f8f5ff;
}
.adopted-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  font-weight: 700;
  color: #344e40;
}
.adopted-coords {
  font: 700 17px/1.5 'IBM Plex Mono', monospace;
  margin: 6px 0;
}
.adopted-check {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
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
.reading-time {
  font-size: 11.5px;
  color: var(--muted);
  font-family: 'IBM Plex Mono', monospace;
}
.all-readings {
  border: 1px dashed var(--border);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 12.5px;
}
.all-readings summary {
  cursor: pointer;
  color: #344e40;
  font-weight: 700;
}
.mini-reading-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mini-reading-list li {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 5px 0;
  border-bottom: 1px dotted #e2e8f0;
  font-size: 12px;
}
.mini-reading-list code {
  font-family: 'IBM Plex Mono', monospace;
}
.writeback-line {
  margin: 0;
  font-size: 12px;
  color: #50665e;
  background: #f1f5f2;
  border-radius: 6px;
  padding: 6px 10px;
}
.muted-empty {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}
.todo-actions,
.receipt-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
  flex-wrap: wrap;
}
.action-hint {
  font-size: 12.5px;
  color: #b42318;
}
.receipt-block {
  margin-top: 12px;
  border: 1px solid #9bd3b4;
  background: #f6fdf9;
  border-radius: 12px;
  padding: 14px 16px;
}
.receipt-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.receipt-title {
  font-weight: 800;
  color: #176b43;
}
.receipt-no {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 12.5px;
  background: #fff;
  border: 1px solid #9bd3b4;
  border-radius: 6px;
  padding: 2px 8px;
  color: #176b43;
}
.receipt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px 18px;
  margin: 0;
}
.receipt-grid dt {
  font-size: 11.5px;
  color: var(--muted);
  margin-bottom: 2px;
}
.receipt-grid dd {
  margin: 0 0 6px;
  font-size: 13px;
  color: #192e27;
}
.recheck-list {
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.recheck-list li {
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #fff;
  padding: 8px 12px;
}
.recheck-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.recheck-conclusion {
  margin: 6px 0 0;
  font-size: 12.5px;
  line-height: 1.7;
  color: #344e40;
}
.recheck-conclusion[data-ok='false'] {
  color: #b42318;
  font-weight: 700;
}
.modal {
  width: min(620px, 100%);
}
.reading-picker {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  margin: 12px 0;
}
.reading-picker legend {
  font-size: 12.5px;
  color: var(--muted);
  padding: 0 6px;
}
.reading-option {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 9px 11px;
  margin-bottom: 8px;
  cursor: pointer;
  background: #fbfdfc;
}
.reading-option.selected {
  border-color: var(--brand);
  background: #f2f8f5;
  box-shadow: 0 0 0 1px var(--brand) inset;
}
.option-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.option-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.option-head code {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 12.5px;
}
.inline-message {
  font-size: 13px;
  padding: 8px 10px;
  border-radius: 6px;
  margin: 8px 0 0;
}
.inline-message.error-text {
  color: #b42318;
  background: #fdeceb;
}
.review-lead {
  font-size: 14px;
  line-height: 1.9;
  background: #f4f7f5;
  border-radius: 8px;
  padding: 10px 12px;
}
.review-recheck-title {
  font-weight: 700;
  margin: 12px 0 4px;
}
@media (max-width: 860px) {
  .zone-panel {
    grid-template-columns: 1fr;
  }
}
</style>
