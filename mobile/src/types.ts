export type LaneStatus = 'active' | 'inactive' | 'maintenance' | 'contingency'

export interface Lane {
  id: string
  name: string
  address: string
  latitude: number
  longitude: number
  status: LaneStatus
  totalSpaces: number
  availableSpaces: number
  ratePerHour: number
  currency: string
}

export interface LatLng {
  latitude: number
  longitude: number
}

export type Availability = 'high' | 'low' | 'full' | 'unavailable'
