/**
 * 手机定位适配层：统一走标准 navigator.geolocation，
 * 回调通过闭包把结果送回「发起时绑定的队员 + 请求令牌」，
 * 迟到回调不会因为界面当前切换到另一名队员而串单。
 */
import { settleDeviceError, settleDeviceReading } from './location-store'

export interface GeoPosition {
  lng: number
  lat: number
  accuracy?: number | null
}

export interface GeoErrorLike {
  code?: number
  message?: string
}

interface GeoNavigator {
  geolocation?: {
    getCurrentPosition: (
      success: (position: { coords: { longitude: number; latitude: number; accuracy?: number } }) => void,
      error?: (error: { code: number; message: string }) => void,
      options?: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number },
    ) => void
  }
  permissions?: {
    query: (descriptor: { name: string }) => Promise<{ state: string }>
  }
}

export type PermissionStateLike = 'granted' | 'denied' | 'prompt' | 'unknown'

export async function queryGeolocationPermission(): Promise<PermissionStateLike> {
  if (typeof navigator === 'undefined') return 'unknown'
  const geoNav = navigator as unknown as GeoNavigator
  if (!geoNav.permissions?.query) return 'unknown'
  try {
    const result = await geoNav.permissions.query({ name: 'geolocation' })
    if (result.state === 'granted' || result.state === 'denied' || result.state === 'prompt') {
      return result.state
    }
    return 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * 发起一次测定。memberId / token 在调用时固定，回调无论多晚返回都只落到该队员。
 * 返回 cancel 仅用于组件卸载时标记（结果仍会落库，保证迟到读数可被区域管控使用）。
 */
export function requestDeviceMeasurement(memberId: string, token: string): void {
  if (typeof navigator === 'undefined') {
    settleDeviceError(memberId, token, { code: -1, message: '当前环境不支持 navigator.geolocation' })
    return
  }
  const geoNav = navigator as unknown as GeoNavigator
  if (!geoNav.geolocation) {
    settleDeviceError(memberId, token, { code: -1, message: '浏览器未提供 geolocation 接口' })
    return
  }
  const requestedAt = new Date().toISOString()
  let settled = false
  try {
    geoNav.geolocation.getCurrentPosition(
      (position) => {
        if (settled) return
        settled = true
        const lng = Number(position.coords.longitude)
        const lat = Number(position.coords.latitude)
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
          settleDeviceError(memberId, token, { code: 2, message: '返回坐标不是有效数字' })
          return
        }
        settleDeviceReading(memberId, {
          token,
          lng,
          lat,
          accuracyMeters: position.coords.accuracy ?? null,
          requestedAt,
        })
      },
      (error) => {
        if (settled) return
        settled = true
        settleDeviceError(memberId, token, { code: error?.code, message: error?.message })
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 },
    )
  } catch (error) {
    if (settled) return
    settled = true
    settleDeviceError(memberId, token, {
      code: -1,
      message: error instanceof Error ? error.message : '定位调用异常',
    })
  }
}
