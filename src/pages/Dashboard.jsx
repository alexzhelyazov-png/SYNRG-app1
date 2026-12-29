import { useState, useEffect, useRef } from 'react'
import { DndContext, closestCenter, PointerSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, useSortable, arrayMove } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import ClientWorkout from './ClientWorkout'
import { Box, Typography, TextField, Button, Chip, Paper, Switch, Collapse, Tabs, Tab, IconButton, Tooltip, Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material'
import MyInvoicesSection from '../components/MyInvoicesSection'
import { DB } from '../lib/db'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import ArrowForwardIcon from '@mui/icons-material/ArrowForward'
import DragIndicatorIcon from '@mui/icons-material/DragIndicator'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import EditIcon from '@mui/icons-material/Edit'
import CheckIcon from '@mui/icons-material/Check'
import RestaurantIcon from '@mui/icons-material/Restaurant'
import MonitorWeightIcon from '@mui/icons-material/MonitorWeight'
import DirectionsWalkIcon from '@mui/icons-material/DirectionsWalk'
import WaterDropIcon from '@mui/icons-material/WaterDrop'
import AssignmentIcon from '@mui/icons-material/Assignment'
import FitnessCenterIcon from '@mui/icons-material/FitnessCenter'
import MenuBookIcon from '@mui/icons-material/MenuBook'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import { useApp } from '../context/AppContext'
import { useBooking } from '../context/BookingContext'
import { WORKOUT_CATEGORIES } from '../lib/constants'
import { isFullAdmin } from '../lib/bookingUtils'
import { isGuestBooking, bookingLabel } from '../lib/guestBooking'
import GuestInfoDialog from '../components/GuestInfoDialog'
import ClientCoachCard from '../components/ClientCoachCard'
import ExerciseTests from '../components/ExerciseTests'
import { C, EASE } from '../theme'
import PushToggle from '../components/PushToggle'
import ViberInvitePopup from '../components/ViberInvitePopup'
import FoodTracker from './FoodTracker'
import WeightTracker from './WeightTracker'
import { todayDate, fmt1, parseDate, inputToDate } from '../lib/utils'
import { computeReminders } from '../lib/reminders'
import {
  creditsRemaining, effectiveValidTo, isoToday, isoDatePlusDays, daysUntilExpiry, fmtValidTo,
  groupByDate, dayLabel, fmtTime, canClientBook, canClientCancel, isPlanActive, planLabel,
} from '../lib/bookingUtils'
import { hasModule, hasAnyModule } from '../lib/modules'
import { matchMainLift, suggestNextStep, findLastPerformance } from '../lib/workoutProgression'

// ─── Reminder banners (client) ───────────────────────────────────
function ReminderBanners() {
  const { client, auth, t, setView, dismissReaction, updateReminderSettings } = useApp()
  const [localDismissed, setLocalDismissed] = useState({})
  const [settingsOpen,   setSettingsOpen]   = useState(false)

  // Phone notifications. Staff-only for now — a denied prompt is sticky on iOS,
  // so coaches shake it out before it reaches the client base. Drop `pushBeta`
  // to open it to everyone.
  const pushBeta = auth.role === 'coach' || auth.role === 'admin'

  const allReminders = computeReminders(client)
  const visible = allReminders.filter(r => !localDismissed[r.id])

  function dismiss(id, reactionId) {
    setLocalDismissed(p => ({ ...p, [id]: true }))
    if (reactionId) dismissReaction(reactionId)
  }

  const settings = client.reminderSettings || {}

  if (visible.length === 0 && !settingsOpen) {
    return (
      <Box sx={{ mb: 2.5, display: 'flex', justifyContent: 'flex-end' }}>
        <Button
          size="small"
          onClick={() => setSettingsOpen(true)}
          sx={{ color: C.muted, fontSize: '12px', '&:hover': { color: C.purple } }}
        >
          {t('remindersTitle')}
        </Button>
      </Box>
    )
  }

  return (
    <Box sx={{ mb: 2.5, animation: `fadeInUp 0.22s ${EASE.decelerate} both` }}>
      {visible.map(r => {
        let icon, msg, actions = null

        if (r.type === 'protein') {
          icon = 'P'
          msg  = t('reminderProteinMsg')
            .replace('{cur}',    r.current)
            .replace('{needed}', r.needed)
            .replace('{tgt}',    r.target)
          actions = (
            <Box sx={{ display: 'flex', gap: 0.75, mt: 1, flexWrap: 'wrap' }}>
              {[
                [t('addShake')],
                [t('addSkyr')],
                [t('addChicken')],
              ].map(([label]) => (
                <Button
                  key={label}
                  size="small"
                  variant="outlined"
                  onClick={() => { setView(auth.role === 'client' ? 'progress' : 'food'); dismiss(r.id) }}
                  sx={{
                    fontSize: '12px', py: '3px', px: 1.25,
                    borderRadius: '99px', borderColor: C.primaryA20,
                    color: C.purple, '&:hover': { background: C.accentSoft },
                  }}
                >{label}</Button>
              ))}
            </Box>
          )
        } else if (r.type === 'weight') {
          icon = 'W'
          msg  = r.daysSince === null
            ? t('reminderWeightFirst')
            : t('reminderWeightMsg').replace('{days}', r.daysSince)
          actions = (
            <Button size="small" onClick={() => { setView(auth.role === 'client' ? 'progress' : 'weight'); dismiss(r.id) }}
              sx={{ mt: 0.75, fontSize: '12px', color: C.purple, p: 0 }}>
              → {t('navProgress')}
            </Button>
          )
        } else if (r.type === 'foodLog') {
          icon = 'F'
          msg  = t('reminderFoodMsg')
          actions = (
            <Button size="small" onClick={() => { setView(auth.role === 'client' ? 'progress' : 'food'); dismiss(r.id) }}
              sx={{ mt: 0.75, fontSize: '12px', color: C.purple, p: 0 }}>
              → {t('navProgress')}
            </Button>
          )
        } else if (r.type === 'coach') {
          icon = r.reactionType === 'like' ? '+' : '»'
          msg  = r.reactionType === 'like'
            ? `${r.trainerName}: Браво!`
            : `${r.trainerName}: "${r.message}"`
        }

        return (
          <Box
            key={r.id}
            sx={{
              display:      'flex',
              alignItems:   'flex-start',
              gap:          1.25,
              p:            '12px 14px',
              mb:           1,
              background:   r.type === 'coach' ? C.accentSoft : 'rgba(255,255,255,0.04)',
              border:       `1px solid ${r.type === 'coach' ? C.primaryA20 : C.border}`,
              borderRadius: '14px',
            }}
          >
            <Box sx={{
              width: 28, height: 28, borderRadius: '8px',
              background: r.type === 'coach' ? C.primary : C.border,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '12px', fontWeight: 800, color: r.type === 'coach' ? '#0A2E0F' : C.muted,
              flexShrink: 0,
            }}>
              {icon}
            </Box>
            <Box sx={{ flex: 1 }}>
              <Typography sx={{ fontSize: '13.5px', color: C.text, fontWeight: r.type === 'coach' ? 600 : 400 }}>
                {msg}
              </Typography>
              {actions}
            </Box>
            <Button
              size="small"
              onClick={() => dismiss(r.id, r.reactionId)}
              sx={{ color: C.muted, minWidth: 'auto', p: '2px 6px', fontSize: '12px',
                '&:hover': { color: C.text } }}
            >
              {t('dismissLbl')}
            </Button>
          </Box>
        )
      })}

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 0.5 }}>
        <Button
          size="small"
          onClick={() => setSettingsOpen(p => !p)}
          sx={{ color: C.muted, fontSize: '12px', '&:hover': { color: C.purple } }}
        >
          {t('reminderSettingsTitle')}
        </Button>
      </Box>

      <Collapse in={settingsOpen}>
        <Paper sx={{ p: 2, mt: 1, border: `1px solid ${C.border}` }}>
          {pushBeta && <PushToggle />}
          {[
            ['protein',  t('proteinReminderLbl')],
            ['weight',   t('weightReminderLbl')],
            ['foodLog',  t('foodLogReminderLbl')],
            ['coach',    t('coachReminderLbl')],
          ].map(([key, label]) => (
            <Box key={key} sx={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              py: 0.75,
              borderBottom: key !== 'coach' ? `1px solid ${C.border}` : 'none',
            }}>
              <Typography sx={{ fontSize: '13.5px' }}>{label}</Typography>
              <Switch
                size="small"
                checked={settings[key] !== false}
                onChange={e => updateReminderSettings({ ...settings, [key]: e.target.checked })}
                sx={{
                  '& .MuiSwitch-switchBase.Mui-checked': { color: C.primary },
                  '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { background: C.primary },
                }}
              />
            </Box>
          ))}
        </Paper>
      </Collapse>
    </Box>
  )
}


// ─── Persisted recent client IDs (survives remounts) ─────────────
let _recentClientIds = []

// ─── Coach dashboard: "Днес" / "Следваща смяна" session groups ──
// The full client list used to live here too — moved to its own
// "Клиенти" bottom-nav tab (CoachClients below) so switching between
// clients mid-session doesn't require detouring through this view.
//
// Replaces the old plain TodayScheduleCard: slots are grouped by hour and
// each booked client is a tappable row that opens their workout directly
// (today's date, or — from "Следваща смяна" — the date of that future visit),
// with a quick-switch strip of up to 3 sibling clients from the same slot.
function DashboardCoach() {
  const {
    t, auth, realClients, client,
    setSelIdx, setCoachClientMode, setViewingCoach, setShowClientMenu,
    saveWorkoutDraft, restoreWorkoutDraft, setWorkoutDate,
    setActiveSlotClients, setActiveSessionDate,
  } = useApp()
  const { slots, slotBookings, loadSlots, loadSlotBookingsBatch, updateGuestInfo } = useBooking()

  const [subTab, setSubTab] = useState('today') // 'today' | 'next'
  const [guestView, setGuestView] = useState(null) // { booking, slot } — free trial details
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const fetched = await loadSlots(isoToday(), isoDatePlusDays(30))
        const mine = (fetched || []).filter(s => s.coach_name === auth.name)
        // Batched (one request, chunked) instead of one-request-per-slot —
        // the old per-slot loop stretched this to ~a minute on mobile
        // networks for a coach with ~20-30 slots in the 30-day window.
        // Also covered by this effect's own try/catch so a transient
        // network error never leaves the screen stuck on "…" forever.
        if (mine.length) await loadSlotBookingsBatch(mine.map(s => s.id))
      } catch (e) {
        console.error('[DashboardCoach] failed to load sessions:', e)
      } finally {
        if (!cancelled) setLoaded(true)
      }
    })()
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.name])

  const today = isoToday()
  const mySlots = (slots || []).filter(s => s.coach_name === auth.name)
  const todaySlots = mySlots.filter(s => s.slot_date === today).sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''))

  const nextShiftDate = mySlots
    .filter(s => s.slot_date > today && s.booked_count > 0)
    .map(s => s.slot_date)
    .sort()[0] || null
  const nextShiftSlots = nextShiftDate
    ? mySlots.filter(s => s.slot_date === nextShiftDate).sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''))
    : []

  const openSessionClient = (slot, booking, slotRoster) => {
    // Free trial ("Нов клиент"): show the details from the phone call.
    if (isGuestBooking(booking)) { setGuestView({ booking, slot }); return }
    const ri = realClients.findIndex(c => c.id === booking.client_id)
    if (ri < 0) return
    if (client?.id) saveWorkoutDraft(client.id)
    setSelIdx(ri)
    restoreWorkoutDraft(booking.client_id)
    setWorkoutDate(slot.slot_date) // overrides any stale date left over from a draft
    setActiveSlotClients(slotRoster.slice(0, 3))
    setActiveSessionDate(slot.slot_date)
    setViewingCoach(null)
    setCoachClientMode(true)
    setShowClientMenu(false)
  }

  const renderSlotGroup = (slotList) => {
    if (!slotList.length) return null
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {slotList.map(s => {
          const bookings = slotBookings[s.id] || []
          // Trial guests share one placeholder account — keep them out of quick-switch.
          const roster = bookings.filter(b => !isGuestBooking(b)).map(b => ({ id: b.client_id, name: b.client_name }))
          return (
            <Box key={s.id} sx={{
              py: 1, px: 1.25, borderRadius: '12px',
              background: bookings.length > 0 ? C.accentSoft : 'rgba(255,255,255,0.03)',
              border: `1px solid ${bookings.length > 0 ? C.primaryA20 : C.border}`,
            }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: bookings.length ? 0.5 : 0 }}>
                <Typography sx={{ fontSize: '13.5px', fontWeight: 700, color: C.text, minWidth: '50px', fontFamily: "'MontBlanc', sans-serif" }}>
                  {(s.start_time || '').slice(0, 5)}
                </Typography>
                <Typography sx={{ fontSize: '12px', fontWeight: 700, color: bookings.length > 0 ? C.text : C.muted }}>
                  {s.booked_count}/{s.capacity}
                </Typography>
              </Box>
              {bookings.length > 0 && (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: '4px', pl: '58px' }}>
                  {bookings.map(b => (
                    <Box key={b.id} data-testid="session-client-row" onClick={() => openSessionClient(s, b, roster)} sx={{
                      display: 'flex', alignItems: 'center', gap: 1, py: 0.5, px: 0.75,
                      borderRadius: '8px', cursor: 'pointer',
                      '&:hover': { background: 'rgba(255,255,255,0.06)' },
                    }}>
                      <Typography sx={{ fontSize: '13px', color: C.text, fontWeight: 600 }}>{bookingLabel(b)}</Typography>
                    </Box>
                  ))}
                </Box>
              )}
            </Box>
          )
        })}
      </Box>
    )
  }

  return (
    <Paper sx={{ p: 2, mb: 2.5, border: `1px solid ${C.border}`, borderRadius: '16px', animation: `fadeInUp 0.22s ${EASE.decelerate} both` }}>
      <Box sx={{ display: 'flex', gap: 0.75, mb: 1.5 }}>
        {[
          { key: 'today', label: t('sessionsToday') || 'Днес' },
          { key: 'next',  label: t('sessionsNextShift') || 'Следваща смяна' },
        ].map(({ key, label }) => {
          const active = subTab === key
          return (
            <Chip key={key} label={label} onClick={() => setSubTab(key)} sx={{
              background: active ? C.primary : 'rgba(255,255,255,0.04)',
              color: active ? '#0A2E0F' : C.text,
              border: `1px solid ${active ? C.primary : C.border}`,
              fontWeight: active ? 800 : 500, fontSize: '13px', cursor: 'pointer',
              '& .MuiChip-label': { px: 1.5 },
            }} />
          )
        })}
      </Box>

      {!loaded && (
        <Typography sx={{ fontSize: '13px', color: C.muted, textAlign: 'center', py: 2 }}>…</Typography>
      )}

      {loaded && subTab === 'today' && (
        todaySlots.length
          ? renderSlotGroup(todaySlots)
          : <Typography sx={{ fontSize: '13px', color: C.muted, textAlign: 'center', py: 2 }}>{t('noSessionsToday') || 'Нямаш часове днес.'}</Typography>
      )}

      {loaded && subTab === 'next' && (
        nextShiftSlots.length
          ? (
            <>
              <Typography sx={{ fontSize: '12px', color: C.muted, mb: 1 }}>
                {dayLabel(nextShiftDate)} · {nextShiftDate}
              </Typography>
              {renderSlotGroup(nextShiftSlots)}
            </>
          )
          : <Typography sx={{ fontSize: '13px', color: C.muted, textAlign: 'center', py: 2 }}>{t('noUpcomingShift') || 'Няма предстояща смяна с резервации.'}</Typography>
      )}
      <GuestInfoDialog
        open={!!guestView}
        onClose={() => setGuestView(null)}
        booking={guestView ? ((slotBookings[guestView.slot.id] || []).find(b => b.id === guestView.booking.id) || guestView.booking) : null}
        slot={guestView?.slot}
        onSave={updateGuestInfo}
      />
    </Paper>
  )
}

// ─── Coach "Клиенти" tab (full client list + quick switch) ───────
export function CoachClients() {
  const {
    t, visibleClients, realClients, actualIdx, setSelIdx, client,
    setCoachClientMode, setShowClientMenu, setViewingCoach,
    setConfirmDelete, saveWorkoutDraft, restoreWorkoutDraft,
    setActiveSlotClients, setActiveSessionDate,
  } = useApp()

  const [recentIds, setRecentIds] = useState(_recentClientIds)
  const [clientSearch, setClientSearch] = useState('')

  const selectClient = (ri, clientId) => {
    // Save draft for current client before switching
    if (client?.id) saveWorkoutDraft(client.id)
    const updated = [clientId, ..._recentClientIds.filter(id => id !== clientId)]
    _recentClientIds = updated
    setRecentIds(updated)
    setSelIdx(ri)
    restoreWorkoutDraft(clientId)
    // Opened from the full roster, not a session slot — no quick-switch siblings.
    setActiveSlotClients([])
    setActiveSessionDate(null)
    setViewingCoach(null)
    setCoachClientMode(true)
    setShowClientMenu(false)
  }

  // Only show studio clients (those with studio_access module)
  const studioClients = visibleClients.filter(c => hasModule(c.modules, 'studio_access'))

  // Filter by search
  const filteredClients = clientSearch
    ? studioClients.filter(c => c.name.toLowerCase().includes(clientSearch.toLowerCase()))
    : studioClients

  // Sort: recently clicked clients float to top in click order
  const sortedClients = [...filteredClients].sort((a, b) => {
    const ai = recentIds.indexOf(a.id), bi = recentIds.indexOf(b.id)
    if (ai === -1 && bi === -1) return 0
    if (ai === -1) return 1
    if (bi === -1) return -1
    return ai - bi
  })

  return (
    <Paper sx={{ p: 2, mb: 2.5, border: `1px solid ${C.border}`, borderRadius: '16px', animation: `fadeInUp 0.24s ${EASE.decelerate} 0.04s both` }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.25 }}>
        <Typography variant="h3">{t('clientsHeader')}</Typography>
        <Typography sx={{ fontSize: '12px', color: C.muted }}>{studioClients.length} {t('ofClients')}</Typography>
      </Box>
      {studioClients.length > 5 && (
        <TextField
          fullWidth size="small"
          placeholder={t('searchClientPh')}
          value={clientSearch}
          onChange={e => setClientSearch(e.target.value)}
          sx={{ mb: 1.25,
            '& .MuiInputBase-input': { fontSize: '13px', py: '8px' },
            '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border },
          }}
        />
      )}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {sortedClients.map((c, i) => {
          const ri = realClients.findIndex(x => x.name === c.name)
          const isSel = actualIdx === ri
          return (
            <Box key={c.name} onClick={() => selectClient(ri, c.id)} sx={{
              display: 'flex', alignItems: 'center', gap: '12px',
              py: 1.2, px: 1.5, borderRadius: '12px', cursor: 'pointer',
              background: isSel
                ? 'linear-gradient(135deg, rgba(170,169,205,0.14) 0%, rgba(170,169,205,0.08) 100%)'
                : 'rgba(255,255,255,0.04)',
              border: `1px solid ${isSel ? 'rgba(170,169,205,0.3)' : 'rgba(255,255,255,0.06)'}`,
              transition: `all 0.18s ${EASE.standard}`,
              animation: `fadeInUp 0.2s ${EASE.standard} both`,
              animationDelay: `${i * 0.04}s`,
              '&:hover': { background: isSel ? 'rgba(170,169,205,0.16)' : 'rgba(255,255,255,0.07)' },
            }}>
              <Box sx={{
                width: 36, height: 36, borderRadius: '50%',
                background: isSel ? C.primaryContainer : 'rgba(255,255,255,0.08)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '15px', fontWeight: 800, color: isSel ? C.purple : C.muted, flexShrink: 0,
              }}>
                {c.name.charAt(0).toUpperCase()}
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontWeight: 700, fontSize: '14px', color: isSel ? C.purple : C.text, lineHeight: 1.3 }}>
                  {c.name}
                </Typography>
                <Typography sx={{ fontSize: '12px', color: C.muted, mt: 0.2 }}>
                  {c.calorieTarget} kcal · {c.proteinTarget}{t('gUnit')} {t('proteinShortLbl')}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
                {isSel && <Box sx={{ fontSize: '16px', color: C.purple }}>✓</Box>}
                <Tooltip title={t('deleteClientBtn')} arrow>
                  <IconButton size="small"
                    onClick={e => { e.stopPropagation(); setConfirmDelete({ id: c.id, name: c.name }) }}
                    sx={{ color: C.muted, opacity: 0.5, '&:hover': { color: '#F87171', opacity: 1 } }}>
                    <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              </Box>
            </Box>
          )
        })}
        {studioClients.length === 0 && (
          <Typography sx={{ fontSize: '13px', color: C.muted, textAlign: 'center', py: 2 }}>
            {t('noClients')}
          </Typography>
        )}
      </Box>
    </Paper>
  )
}

// ─── Client detail view (shown when coach selects any client) ─────
// ─── Mini SVG Sparkline (weight chart) ───────────────────────────
function Sparkline({ data, width = 120, height = 36, color = C.purple }) {
  if (!data || data.length < 2) return null
  const min = Math.min(...data), max = Math.max(...data)
  const range = max - min || 1
  const pad = 2
  const pts = data.map((v, i) => {
    const x = pad + (i / (data.length - 1)) * (width - pad * 2)
    const y = height - pad - ((v - min) / range) * (height - pad * 2)
    return `${x},${y}`
  }).join(' ')
  return (
    <svg width={width} height={height} style={{ display: 'block' }}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {/* Dot on last point */}
      {(() => {
        const last = data[data.length - 1]
        const x = width - pad
        const y = height - pad - ((last - min) / range) * (height - pad * 2)
        return <circle cx={x} cy={y} r="3" fill={color} />
      })()}
    </svg>
  )
}

// ─── Mini SVG Bar chart (steps) ──────────────────────────────────
function fmtK(v) {
  if (!v) return ''
  if (v >= 1000) return (v / 1000 % 1 === 0 ? v / 1000 : (v / 1000).toFixed(1)) + 'к'
  return String(v)
}

function MiniBarChart({ data, width = 200, height = 48, color = C.purple, showValues = false }) {
  if (!data || data.length === 0) return null
  const max = Math.max(...data.map(d => d.value)) || 1
  const barW = Math.min(22, (width - (data.length - 1) * 3) / data.length)
  const gap = 3
  const topLabelH = showValues ? 14 : 0
  const botLabelH = 14
  const chartH = height - botLabelH - topLabelH
  const svgW = data.length * (barW + gap) - gap
  return (
    <svg width={svgW} height={height} style={{ display: 'block' }}>
      {data.map((d, i) => {
        const x = i * (barW + gap)
        const barH = Math.max(2, (d.value / max) * (chartH - 2))
        const y = topLabelH + (chartH - barH)
        return (
          <g key={i}>
            {/* value label above bar */}
            {showValues && d.value > 0 && (
              <text x={x + barW / 2} y={topLabelH - 2} textAnchor="middle"
                fill="rgba(255,255,255,0.6)" fontSize="8" fontFamily="sans-serif" fontWeight="700">
                {fmtK(d.value)}
              </text>
            )}
            <rect x={x} y={y} width={barW} height={barH} rx={3}
              fill={d.value > 0 ? color : 'rgba(255,255,255,0.06)'}
              opacity={d.value > 0 ? 0.85 : 1} />
            {/* day label below bar */}
            <text x={x + barW / 2} y={height - 1} textAnchor="middle"
              fill="rgba(255,255,255,0.35)" fontSize="9" fontFamily="sans-serif">
              {d.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

// ─── One draggable row in the current-workout editor ────────────
// Only the handle (DragIndicatorIcon) has drag listeners attached — the row
// itself stays a normal flex container so its TextFields remain tappable.
// Two lines per row (name on its own line, scheme/weight below) so the name
// field — the one coaches actually need to read — isn't squeezed to a few
// characters on a phone. The drag handle sits at the far LEFT and delete at
// the far RIGHT, as far apart as the row allows, so a reorder attempt can't
// land on delete by mistake.
function SortableExerciseRow({ id, index, ex, isLast, onUpdateField, onDelete }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }
  return (
    <Box ref={setNodeRef} style={style} sx={{
      py: 0.75,
      borderBottom: !isLast ? `1px solid ${C.border}` : 'none',
      background: isDragging ? 'rgba(255,255,255,0.04)' : 'transparent',
    }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <IconButton size="small" {...attributes} {...listeners}
          sx={{ color: C.muted, p: 0.25, flexShrink: 0, cursor: 'grab', touchAction: 'none' }}>
          <DragIndicatorIcon sx={{ fontSize: 18 }} />
        </IconButton>
        <Typography sx={{ fontSize: '12px', color: C.muted, fontWeight: 700, flexShrink: 0 }}>{index + 1}.</Typography>
        <TextField size="small" value={ex.exercise} onChange={e => onUpdateField('exercise', e.target.value)}
          variant="standard" fullWidth sx={{ '& input': { fontSize: '14px', fontWeight: 600 } }} />
        <Button
          size="small"
          onClick={onDelete}
          sx={{ minWidth: 'auto', flexShrink: 0, background: C.dangerSoft, color: C.danger, border: '1px solid rgba(255,107,157,0.2)', borderRadius: '10px', px: 1.25, py: '4px', fontSize: '13px' }}
        >×</Button>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5, pl: '44px' }}>
        <TextField size="small" value={ex.scheme} onChange={e => onUpdateField('scheme', e.target.value)}
          variant="standard" placeholder="4x8" sx={{ width: '80px', '& input': { fontSize: '13px', color: C.muted } }} />
        <TextField size="small" value={ex.weight} onChange={e => onUpdateField('weight', e.target.value)}
          variant="standard" placeholder="кг" sx={{ width: '70px', '& input': { fontSize: '13px', color: C.muted } }} />
      </Box>
    </Box>
  )
}

export function ClientDetail() {
  const {
    client, auth, t, lang, weeklyRate, setView, showSnackbar,
    setCoachClientMode, updateClientTargets, saveWorkoutDraft, restoreWorkoutDraft,
    exName, setExName, exScheme, setExScheme, exWeight, setExWeight,
    workoutCategory, setWorkoutCategory,
    currentWorkout, setCurrentWorkout,
    workoutDate, setWorkoutDate,
    workoutNotes, setWorkoutNotes,
    addExercise, saveWorkout, deleteWorkout, updateWorkout,
    realClients, setSelIdx, activeSlotClients, activeSessionDate,
  } = useApp()
  const { allPlans, loadAllPlans, slots, slotBookings, extendPlan, adjustCredits } = useBooking()

  const [tab, setTab] = useState(0)
  const [subView, setSubView] = useState(null) // 'weight' | null
  // Scrolled into view after loading a suggestion card, so the coach lands
  // straight on the editable list instead of having to scroll for it.
  const exerciseListRef = useRef(null)
  // Which page of 4 past workouts "Предложи от последните тренировки" shows —
  // reset whenever the category changes so switching tabs doesn't leave the
  // coach paged into a category's older history by accident.
  const [suggestionPage, setSuggestionPage] = useState(0)
  useEffect(() => { setSuggestionPage(0) }, [workoutCategory])
  // Manual single-exercise entry is the LESS common path now that "Предложи
  // от последните тренировки" + inline editing cover most sessions — collapsed
  // behind a toggle instead of always taking up screen space.
  const [showManualEntry, setShowManualEntry] = useState(false)
  // Drag only starts from the row's handle (not the whole row, which also
  // holds editable text fields) — an 8px move/150ms hold threshold stops a
  // tap-to-edit on mobile from being misread as a drag.
  const exerciseDndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
  )
  const [editingTargets, setEditingTargets] = useState(null) // { cal, prot }
  const [mealDayDlg, setMealDayDlg] = useState(null) // date string DD.MM.YYYY or null
  const [editCredits, setEditCredits] = useState(null)   // credits_used value or null
  const [editValidTo, setEditValidTo] = useState(null)   // date string or null
  const [editingWorkout, setEditingWorkout] = useState(null) // { id, items: [...] } or null
  const [markingPaid, setMarkingPaid] = useState(false)
  const isMobile = window.innerWidth < 640
  const isCoach = auth.role === 'coach' || auth.role === 'admin'

  useEffect(() => { loadAllPlans() }, []) // eslint-disable-line

  // ── Profile tab data ──
  const plan    = (allPlans || []).find(p => p.client_id === client.id && p.status === 'active')

  // One tap, right where the coach already is to log the workout — no trip to
  // Admin. Records who/when, and notifies managers instead of a Discord post
  // that's easy to forget.
  async function markPlanPaid() {
    // Only a full admin marks a plan paid — a floor coach could otherwise
    // collect the cash and tap this themselves, unseen. The client's own
    // incentive to reach out (blocked from booking until it's marked) is
    // what makes this trustworthy, and that only holds if the coach on shift
    // has no way to close the loop on their own.
    if (!plan || markingPaid || !isFullAdmin(auth)) return
    setMarkingPaid(true)
    try {
      await DB.update('client_plans', plan.id, {
        is_paid: true,
        paid_at: new Date().toISOString(),
        paid_by: auth.name,
      })
      await DB.insertNotification(
        auth.name, client.name, 'payment',
        `${auth.name} отбеляза ${client.name} като платил ${plan.price} €`
      )
      await loadAllPlans()
      showSnackbar(t('markedPaidMsg') || 'Отбелязано като платено')
    } catch {
      showSnackbar(t('errServer') || 'Грешка — опитай пак', 'error')
    } finally {
      setMarkingPaid(false)
    }
  }
  const remCred = plan ? creditsRemaining(plan) : null
  const today   = isoToday()

  const nextSlot = (slots || [])
    .filter(s => s.slot_date >= today && s.status !== 'cancelled')
    .map(s => ({ slot: s, booking: (slotBookings[s.id] || []).find(b => b.client_id === client.id) }))
    .filter(({ booking }) => !!booking)
    .sort((a, b) => (a.slot.slot_date + a.slot.start_time).localeCompare(b.slot.slot_date + b.slot.start_time))[0] || null

  // Aggregate meals by date (last 7 days) — DD.MM.YYYY to match stored format
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i))
    return `${String(d.getDate()).padStart(2,'0')}.${String(d.getMonth()+1).padStart(2,'0')}.${d.getFullYear()}`
  })
  const mealsByDate = {}
  ;(client.meals || []).forEach(m => {
    if (m.date && last7.includes(m.date)) {
      if (!mealsByDate[m.date]) mealsByDate[m.date] = { kcal: 0, protein: 0, items: [] }
      mealsByDate[m.date].kcal    += (m.kcal || m.calories || 0)
      mealsByDate[m.date].protein += (m.protein || 0)
      mealsByDate[m.date].items.push(m)
    }
  })

  // Sub-view (weight tracker inside client detail)
  if (subView === 'weight') {
    return (
      <>
        <Button size="small" startIcon={<ArrowBackIcon />} onClick={() => setSubView(null)}
          sx={{ color: C.muted, '&:hover': { color: C.purple }, pl: 0, mb: 1 }}>
          {t('backBtn')}
        </Button>
        <WeightTracker />
      </>
    )
  }

  // Switch to a sibling client booked in the same session slot — keeps each
  // client's draft (exercises typed so far) separate via save/restore, and
  // forces the workout date to the slot's date rather than whatever the
  // sibling's last-used draft date happened to be.
  function switchSlotClient(targetId) {
    if (targetId === client?.id) return
    const ri = realClients.findIndex(c => c.id === targetId)
    if (ri < 0) return
    if (client?.id) saveWorkoutDraft(client.id)
    setSelIdx(ri)
    restoreWorkoutDraft(targetId)
    if (activeSessionDate) setWorkoutDate(activeSessionDate)
  }

  return (
    <>
      {/* ── Header: Back + Name + Weekly Rate ── */}
      <Box sx={{ mb: 2, animation: `fadeInUp 0.18s ${EASE.decelerate} both` }}>
        <Button
          size="small"
          onClick={() => { if (client?.id) saveWorkoutDraft(client.id); setCoachClientMode(false) }}
          startIcon={<ArrowBackIcon />}
          sx={{ color: C.muted, '&:hover': { color: C.purple }, pl: 0, mb: 1 }}
        >
          Back
        </Button>

        {/* Quick-switch: up to 3 clients booked in the same session slot */}
        {activeSlotClients.length > 1 && (
          <Box sx={{ display: 'flex', gap: 0.75, mb: 1.25, flexWrap: 'wrap' }}>
            {activeSlotClients.map(c => {
              const isActive = c.id === client?.id
              return (
                <Chip
                  key={c.id}
                  label={c.name}
                  onClick={() => switchSlotClient(c.id)}
                  sx={{
                    background: isActive ? C.primary : 'rgba(255,255,255,0.06)',
                    color: isActive ? '#0A2E0F' : C.text,
                    border: `1px solid ${isActive ? C.primary : C.border}`,
                    fontWeight: isActive ? 800 : 600, fontSize: '13px', cursor: 'pointer',
                    '& .MuiChip-label': { px: 1.25 },
                  }}
                />
              )
            })}
          </Box>
        )}

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="h2">{client.name || '—'}</Typography>
          <Typography sx={{
            fontSize: '15px', fontWeight: 800, fontFamily: "'MontBlanc', sans-serif",
            color: weeklyRate === null ? C.muted : weeklyRate > 0 ? C.orange : C.purple,
          }}>
            {weeklyRate !== null ? `${weeklyRate > 0 ? '+' : ''}${fmt1(weeklyRate)} ${t('kgWeek')}` : '—'}
          </Typography>
        </Box>
        {activeSessionDate && (
          <Typography sx={{ fontSize: '12.5px', color: C.muted, mt: 0.4 }}>
            {dayLabel(activeSessionDate)} · {activeSessionDate}
          </Typography>
        )}

        {isCoach && plan && !plan.is_paid && (
          <Box sx={{
            mt: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 1.5, flexWrap: 'wrap', background: 'rgba(248,113,113,0.1)',
            border: '1px solid rgba(248,113,113,0.25)', borderRadius: '12px', px: 1.75, py: 1.25,
          }}>
            <Typography sx={{ fontSize: '13px', fontWeight: 700, color: '#F87171' }}>
              {t('unpaidPlanLbl') || 'Неплатено'} · {plan.price} €
            </Typography>
            {/* Only a full admin can clear this — a floor coach sees the flag
                (so they can point the client to Viber) but can't act on it. */}
            {isFullAdmin(auth) && (
              <Button
                size="small"
                onClick={markPlanPaid}
                disabled={markingPaid}
                sx={{
                  background: C.primary, color: '#0f1c11', fontWeight: 700, fontSize: '12.5px',
                  px: 1.5, py: 0.5, borderRadius: '8px', textTransform: 'none',
                  '&:hover': { background: C.primaryHover },
                }}
              >
                {markingPaid ? '…' : (t('markPaidBtn') || 'Отбележи платено')}
              </Button>
            )}
          </Box>
        )}
      </Box>

      <ClientCoachCard clientId={client.id} />

      {/* ── 2 Tabs ── */}
      <Tabs
        value={tab}
        onChange={(_, v) => setTab(v)}
        sx={{
          mb: 2.5,
          '& .MuiTabs-indicator': { background: C.primary },
          '& .MuiTab-root': { color: C.muted, fontSize: '13.5px', fontWeight: 600, textTransform: 'none', minWidth: 0, px: 1.75, py: 1 },
          '& .Mui-selected': { color: `${C.purple} !important` },
          borderBottom: `1px solid ${C.border}`,
        }}
      >
        <Tab label={t('todayWorkoutTab')} />
        <Tab label={t('profileTab')} />
      </Tabs>

      {/* ══════ Tab 0: Тренировка днес + История ══════ */}
      {tab === 0 && (
        <Box sx={{ animation: `fadeInUp 0.22s ${EASE.decelerate} both` }}>
          {/* ── Workout builder ── */}
          <Paper sx={{
            border:       `1px solid rgba(170,169,205,0.25)`,
            borderRadius: '20px',
            p:            3,
            background:   'linear-gradient(145deg, rgba(170,169,205,0.04) 0%, #1C1A19 100%)',
            boxShadow:    '0 0 0 1px rgba(170,169,205,0.08), 0 8px 32px rgba(0,0,0,0.3)',
          }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 2.25, flexWrap: 'wrap' }}>
              <Box sx={{
                width: 8, height: 8, borderRadius: '99px',
                background: C.primary, boxShadow: `0 0 10px ${C.primaryGlow}`,
                flexShrink: 0, animation: `pulse 2.5s ${EASE.standard} infinite`,
              }} />
              <Typography variant="h3">{t('workout')} — {inputToDate(workoutDate)}</Typography>
              {isCoach && (
                <TextField type="date" size="small" value={workoutDate} onChange={e => setWorkoutDate(e.target.value)}
                  sx={{ ml: 'auto', width: '150px', '& .MuiInputBase-input': { fontSize: '13px', p: '6px 10px', color: C.text }, '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border }, '& .MuiInputBase-input::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' } }}
                />
              )}
            </Box>

            {/* Category chips */}
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mb: 2.5 }}>
              {WORKOUT_CATEGORIES.map(({ key }) => {
                const active = workoutCategory === key
                return (
                  <Chip
                    key={key}
                    label={t(key)}
                    onClick={() => setWorkoutCategory(key)}
                    sx={{
                      background: active ? C.primary : 'rgba(255,255,255,0.04)',
                      color:      active ? '#0A2E0F' : C.text,
                      border:     `1px solid ${active ? C.primary : C.border}`,
                      fontWeight: active ? 800 : 500,
                      fontSize:   '13px',
                      cursor:     'pointer',
                      transition: `all 0.18s ${EASE.spring}`,
                      '&:hover':  { background: active ? C.primaryHover : C.accentSoft, transform: 'translateY(-1px)' },
                      '& .MuiChip-label': { px: 1.5 },
                    }}
                  />
                )
              })}
            </Box>

            {/* Предложи от последните тренировки от тази категория — коприра
                цяла минала тренировка в текущия draft за редакция. Полезно
                точно когато клиентът не е на фиксиран сплит (напр. обикновено
                предна/задна, но днес е цяло тяло) — гледаме историята на
                РЕАЛНО избраната сега категория, не предполагаем сплит. */}
            {(() => {
              const allCategoryWorkouts = (client.workouts || []).filter(w => w.category === workoutCategory)
              if (!allCategoryWorkouts.length) return null
              const pageStart = suggestionPage * 4
              const pageWorkouts = allCategoryWorkouts.slice(pageStart, pageStart + 4)
              const hasOlder = pageStart + 4 < allCategoryWorkouts.length
              const hasNewer = suggestionPage > 0
              return (
                <Box sx={{ mb: 2 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.6 }}>
                    <Typography sx={{ fontSize: '11px', color: C.muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                      Предложи от последните тренировки
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      <IconButton size="small" disabled={!hasNewer} onClick={() => setSuggestionPage(p => p - 1)}
                        sx={{ color: C.muted, p: 0.25, '&.Mui-disabled': { color: 'rgba(255,255,255,0.08)' } }}>
                        <ArrowBackIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                      <IconButton size="small" disabled={!hasOlder} onClick={() => setSuggestionPage(p => p + 1)}
                        data-testid="suggestions-older-btn"
                        sx={{ color: C.muted, p: 0.25, '&.Mui-disabled': { color: 'rgba(255,255,255,0.08)' } }}>
                        <ArrowForwardIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    </Box>
                  </Box>
                  <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    {pageWorkouts.map(w => (
                      <Box key={w.id} onClick={() => {
                        setCurrentWorkout((w.items || []).map(it => ({ ...it })))
                        // The list only renders once currentWorkout is non-empty, so wait
                        // a tick for that render before scrolling to it.
                        setTimeout(() => exerciseListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
                      }} sx={{
                        p: 1.25, borderRadius: '10px', cursor: 'pointer',
                        background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}`,
                        '&:hover': { background: 'rgba(255,255,255,0.07)' },
                      }}>
                        <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.text, mb: 0.5 }}>{w.date}</Typography>
                        {(w.items || []).filter(it => it.exercise).length ? (
                          (w.items || []).filter(it => it.exercise).map((it, idx) => (
                            <Typography key={idx} sx={{ fontSize: '12px', color: C.muted, lineHeight: 1.6 }}>
                              {idx + 1}. {it.exercise}
                            </Typography>
                          ))
                        ) : (
                          <Typography sx={{ fontSize: '12px', color: C.muted }}>—</Typography>
                        )}
                      </Box>
                    ))}
                  </Box>
                </Box>
              )
            })()}

            {/* Manual entry — collapsed by default; "Предложи от последните
                тренировки" above + inline editing on the list below cover the
                common case, so this is a fallback, not the primary flow. */}
            {!showManualEntry ? (
              <Button
                onClick={() => setShowManualEntry(true)}
                fullWidth
                sx={{
                  mb: 2, py: 1, fontSize: '13.5px', fontWeight: 700, textTransform: 'none',
                  color: C.muted, border: `1px dashed ${C.border}`, borderRadius: '12px',
                  '&:hover': { background: 'rgba(255,255,255,0.04)', color: C.text },
                }}
              >
                + {t('workout')} ({t('addManually') || 'ръчно'})
              </Button>
            ) : (
            <>
            {/* Exercise name */}
            <Box sx={{ mb: 1.25 }}>
              <Typography sx={{ fontSize: '11px', color: C.muted, mb: 0.6, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                {t('exerciseLbl')}
              </Typography>
              <TextField
                fullWidth
                placeholder={t('exPlaceholder')}
                value={exName}
                onChange={e => setExName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addExercise()}
                inputProps={{ style: { fontSize: '15px', padding: '12px 14px' } }}
              />
              {/* Прогресия с малка стъпка — само за разпознати основни
                  упражнения (клек/тяга/бг клек/набирания/л.о./лежанка/
                  раменна преса), и само когато последното изпълнение се
                  парсва чисто. Никога не гадае число. */}
              {(() => {
                if (!matchMainLift(exName)) return null
                const last = findLastPerformance(client.workouts, exName)
                const suggestion = last ? suggestNextStep(last.scheme, last.weight) : null
                if (!last) {
                  return (
                    <Typography sx={{ fontSize: '12px', color: C.muted, mt: 0.75 }}>
                      Няма предишна история за това упражнение.
                    </Typography>
                  )
                }
                if (!suggestion) {
                  return (
                    <Typography sx={{ fontSize: '12px', color: C.muted, mt: 0.75 }}>
                      Последно ({last.date}): {last.scheme} · {last.weight} кг
                    </Typography>
                  )
                }
                return (
                  <Box sx={{
                    mt: 0.75, p: 1, borderRadius: '10px',
                    background: C.accentSoft, border: `1px solid ${C.primaryA20}`,
                    display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap',
                  }}>
                    <Typography sx={{ fontSize: '12px', color: C.muted }}>
                      Последно ({last.date}): {last.scheme} · {last.weight} кг → Предложение: {suggestion.scheme} · {suggestion.weight} кг
                    </Typography>
                    <Button
                      size="small"
                      onClick={() => { setExScheme(suggestion.scheme); setExWeight(suggestion.weight) }}
                      sx={{
                        ml: 'auto', background: C.primary, color: '#0A2E0F', fontWeight: 700,
                        fontSize: '12px', px: 1.25, py: 0.25, borderRadius: '8px', textTransform: 'none',
                        '&:hover': { background: C.primaryHover },
                      }}
                    >
                      Приеми целта
                    </Button>
                  </Box>
                )
              })()}
            </Box>

            {/* Scheme quick-select */}
            <Box sx={{ mb: 1.25 }}>
              <Typography sx={{ fontSize: '11px', color: C.muted, mb: 0.6, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                {t('setsReps')}
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mb: 0.75 }}>
                {['3x6','3x8','3x10','3x12','3x15','3x20','4x6','4x8','4x10','4x12','4x15','4x20'].map(s => (
                  <Chip key={s} label={s} size="small" onClick={() => setExScheme(s)}
                    sx={{
                      fontWeight: 700, fontSize: '12px',
                      background: exScheme === s ? C.primary : 'rgba(255,255,255,0.06)',
                      color: exScheme === s ? C.primaryOn : C.text,
                      border: `1px solid ${exScheme === s ? C.primary : 'rgba(255,255,255,0.1)'}`,
                      '&:hover': { background: exScheme === s ? C.primaryHover : 'rgba(255,255,255,0.1)' },
                    }} />
                ))}
              </Box>
              <TextField
                fullWidth size="small"
                placeholder="4x8"
                value={exScheme}
                onChange={e => setExScheme(e.target.value)}
                inputProps={{ style: { fontSize: '13px', padding: '8px 12px' } }}
              />
            </Box>

            {/* Weight quick-select */}
            <Box sx={{ mb: 1.75 }}>
              <Typography sx={{ fontSize: '11px', color: C.muted, mb: 0.6, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                {t('kgLbl')}
              </Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 0.5, mb: 0.75 }}>
                {[0,'2x2','2x4',10,15,20,25,30,35,40,45,50,55,60,65,70,75,80].map(w => (
                  <Chip key={w} label={w === 0 ? '0' : w} size="small" onClick={() => setExWeight(String(w))}
                    sx={{
                      fontWeight: 700, fontSize: '11px', justifyContent: 'center',
                      background: exWeight === String(w) ? '#D4AF37' : 'rgba(255,255,255,0.06)',
                      color: exWeight === String(w) ? '#000' : C.text,
                      border: `1px solid ${exWeight === String(w) ? '#D4AF37' : 'rgba(255,255,255,0.1)'}`,
                      '&:hover': { background: exWeight === String(w) ? '#D4AF37' : 'rgba(255,255,255,0.1)' },
                      '& .MuiChip-label': { px: 0.5 },
                    }} />
                ))}
              </Box>
              <TextField
                fullWidth size="small"
                placeholder="80"
                value={exWeight}
                onChange={e => setExWeight(e.target.value)}
                inputProps={{ style: { fontSize: '13px', padding: '8px 12px' } }}
              />
            </Box>

            {/* Add exercise button */}
            <Button
              variant="contained" color="primary" onClick={addExercise} fullWidth
              sx={{ py: 1.5, fontSize: '15px', fontWeight: 700, mb: 0.5 }}
            >+ {t('exerciseLbl')}</Button>
            </>
            )}

            {/* Current exercises list — drag the handle to reorder */}
            {currentWorkout.length > 0 && (
              <Box ref={exerciseListRef} sx={{ background: 'rgba(0,0,0,0.3)', border: `1px solid ${C.border}`, borderRadius: '14px', p: 1.75, mb: 2, scrollMarginTop: '12px' }}>
                <Typography sx={{ fontSize: '11px', color: C.muted, mb: 1.25, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.7px' }}>
                  {t(workoutCategory)} · {currentWorkout.length} {t('exercisesLbl')}
                </Typography>
                <DndContext
                  sensors={exerciseDndSensors}
                  collisionDetection={closestCenter}
                  onDragEnd={({ active, over }) => {
                    if (!over || active.id === over.id) return
                    setCurrentWorkout(prev => arrayMove(prev, active.id, over.id))
                  }}
                >
                  <SortableContext items={currentWorkout.map((_, i) => i)} strategy={verticalListSortingStrategy}>
                    {currentWorkout.map((ex, i) => (
                      <SortableExerciseRow
                        key={i} id={i} index={i} ex={ex} isLast={i === currentWorkout.length - 1}
                        onUpdateField={(field, value) => setCurrentWorkout(prev => prev.map((item, j) => j === i ? { ...item, [field]: value } : item))}
                        onDelete={() => setCurrentWorkout(prev => prev.filter((_, j) => j !== i))}
                      />
                    ))}
                  </SortableContext>
                </DndContext>
                <Button
                  size="small"
                  data-testid="add-exercise-row"
                  onClick={() => setCurrentWorkout(prev => [...prev, { exercise: '', scheme: '', weight: '' }])}
                  sx={{
                    mt: 1, color: C.muted, fontSize: '12.5px', fontWeight: 700, textTransform: 'none',
                    '&:hover': { color: C.text, background: 'rgba(255,255,255,0.04)' },
                  }}
                >+ {t('addRowBtn') || 'Добави упражнение'}</Button>
              </Box>
            )}

            {/* Notes — visible to whichever coach runs the client's next session */}
            <TextField
              fullWidth multiline minRows={2}
              placeholder={t('workoutNotesPlaceholder') || 'Бележки към тренировката (напр. болка в рамото, по-леко тегло)...'}
              value={workoutNotes}
              onChange={e => setWorkoutNotes(e.target.value)}
              sx={{ mb: 1.5, '& .MuiInputBase-input': { fontSize: '13px' } }}
            />

            {/* Save button */}
            <Button
              variant="contained" fullWidth disabled={!currentWorkout.length} onClick={saveWorkout}
              sx={{
                py: 1.875, fontSize: '15px', fontWeight: 800, letterSpacing: '0.3px',
                background: currentWorkout.length ? `linear-gradient(135deg, ${C.primary}, ${C.primaryDeep})` : 'rgba(255,255,255,0.06)',
                color: currentWorkout.length ? C.primaryOn : 'rgba(255,255,255,0.3)',
                '&.Mui-disabled': { background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.3)' },
              }}
            >
              {t('saveWorkout')} ({currentWorkout.length} {t('exercisesLbl')})
            </Button>
          </Paper>

          {/* ── Workout history (inline below) ── */}
          {(client.workouts || []).length > 0 && (
            <Box sx={{ mt: 3 }}>
              <Typography variant="h3" sx={{ mb: 1.5, px: 0.5 }}>{t('workoutHistory')}</Typography>
              {client.workouts.map((w, i) => (
                <Paper key={w.id || i} sx={{ mb: 1.5, p: 2, border: `1px solid ${C.border}`, borderRadius: '14px' }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1, alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                      <Typography sx={{ fontWeight: 700, fontSize: '14px', color: i === 0 ? C.purple : C.text }}>{w.date}</Typography>
                      {w.category && (
                        <Chip label={t(w.category)} size="small" sx={{ background: C.purpleSoft, color: C.purple, border: '1px solid rgba(200,197,255,0.2)', fontSize: '11px', fontWeight: 600 }} />
                      )}
                    </Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      <Typography sx={{ color: C.muted, fontSize: '12px' }}>{w.coach || '—'}</Typography>
                      {isCoach && (
                        <>
                          <IconButton size="small" onClick={() => setEditingWorkout(editingWorkout?.id === w.id ? null : { id: w.id, date: w.date, category: w.category || '', items: w.items.map(ex => ({ ...ex })), notes: w.notes || '' })}
                            sx={{ color: editingWorkout?.id === w.id ? C.primary : C.muted, ml: 1 }}><EditIcon sx={{ fontSize: 14 }} /></IconButton>
                          {/* Pushed to the far side of the row (not right next to Edit) —
                              a fat-finger tap here permanently deletes a logged workout. */}
                          <IconButton size="small" onClick={() => deleteWorkout(w.id)}
                            sx={{ color: C.muted, ml: 2.5, '&:hover': { color: '#F87171' } }}><DeleteOutlineIcon sx={{ fontSize: 14 }} /></IconButton>
                        </>
                      )}
                    </Box>
                  </Box>
                  {editingWorkout?.id === w.id ? (
                    <>
                      {/* Date & category edit */}
                      <Box sx={{ display: 'flex', gap: 1, mb: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
                        <TextField size="small" type="date" value={editingWorkout.date || ''}
                          onChange={e => setEditingWorkout({ ...editingWorkout, date: e.target.value })}
                          inputProps={{ style: { fontSize: '12px', padding: '6px 8px' } }}
                          sx={{ width: 140 }} />
                        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                          {WORKOUT_CATEGORIES.map(({ key }) => {
                            const active = editingWorkout.category === key
                            return (
                              <Chip key={key} label={t(key)} size="small"
                                onClick={() => setEditingWorkout({ ...editingWorkout, category: key })}
                                sx={{
                                  background: active ? C.purpleSoft : 'rgba(255,255,255,0.04)',
                                  color: active ? C.purple : C.muted,
                                  border: `1px solid ${active ? 'rgba(200,197,255,0.3)' : C.border}`,
                                  fontWeight: active ? 700 : 500, fontSize: '11px', cursor: 'pointer',
                                  '&:hover': { background: active ? C.purpleSoft : 'rgba(255,255,255,0.08)' },
                                }} />
                            )
                          })}
                        </Box>
                      </Box>
                      {editingWorkout.items.map((ex, j) => (
                        <Box key={j} sx={{ display: 'grid', gridTemplateColumns: '1fr 80px 60px auto', gap: 0.75, py: 0.5, alignItems: 'center' }}>
                          <TextField size="small" value={ex.exercise} onChange={e => { const items = [...editingWorkout.items]; items[j] = { ...items[j], exercise: e.target.value }; setEditingWorkout({ ...editingWorkout, items }) }}
                            inputProps={{ style: { fontSize: '12px', padding: '6px 8px' } }} />
                          <TextField size="small" value={ex.scheme} onChange={e => { const items = [...editingWorkout.items]; items[j] = { ...items[j], scheme: e.target.value }; setEditingWorkout({ ...editingWorkout, items }) }}
                            inputProps={{ style: { fontSize: '12px', padding: '6px 8px' } }} />
                          <TextField size="small" value={ex.weight} onChange={e => { const items = [...editingWorkout.items]; items[j] = { ...items[j], weight: e.target.value }; setEditingWorkout({ ...editingWorkout, items }) }}
                            inputProps={{ style: { fontSize: '12px', padding: '6px 8px' } }} />
                          <IconButton size="small" onClick={() => { const items = editingWorkout.items.filter((_, k) => k !== j); setEditingWorkout({ ...editingWorkout, items }) }}
                            sx={{ color: C.muted, '&:hover': { color: '#F87171' } }}><DeleteOutlineIcon sx={{ fontSize: 14 }} /></IconButton>
                        </Box>
                      ))}
                      <Button size="small" onClick={() => setEditingWorkout({ ...editingWorkout, items: [...editingWorkout.items, { exercise: '', scheme: '', weight: '' }] })}
                        sx={{ fontSize: '12px', color: C.primary, mt: 0.5 }}>+ {t('addExerciseBtn') || 'Упражнение'}</Button>
                      <TextField
                        fullWidth multiline minRows={2} size="small"
                        placeholder={t('workoutNotesPlaceholder') || 'Бележки към тренировката...'}
                        value={editingWorkout.notes || ''}
                        onChange={e => setEditingWorkout({ ...editingWorkout, notes: e.target.value })}
                        sx={{ mt: 1, '& .MuiInputBase-input': { fontSize: '12px' } }}
                      />
                      <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
                        <Button size="small" variant="contained" onClick={() => { updateWorkout(editingWorkout.id, editingWorkout.items.filter(ex => ex.exercise.trim()), { date: editingWorkout.date, category: editingWorkout.category, notes: (editingWorkout.notes || '').trim() }); setEditingWorkout(null) }}
                          sx={{ fontSize: '12px', fontWeight: 700, background: C.primary, color: C.primaryOn }}>{t('saveBtn') || 'Запази'}</Button>
                        <Button size="small" onClick={() => setEditingWorkout(null)}
                          sx={{ fontSize: '12px', color: C.muted }}>{t('cancelBtn') || 'Откажи'}</Button>
                      </Box>
                    </>
                  ) : (
                    <>
                      {(w.items || []).map((ex, j) => (
                        <Box key={j} sx={{ display: 'grid', gridTemplateColumns: '1fr 90px 60px', gap: 1, py: 0.6, borderBottom: j < w.items.length - 1 ? `1px solid ${C.border}` : 'none' }}>
                          <Typography sx={{ color: C.text, fontWeight: 600, fontSize: '13px' }}>{ex.exercise}</Typography>
                          <Typography sx={{ color: C.muted, fontSize: '12.5px' }}>{ex.scheme}</Typography>
                          <Typography sx={{ color: C.muted, fontSize: '12.5px', textAlign: 'right' }}>{ex.weight} {t('kgUnit')}</Typography>
                        </Box>
                      ))}
                      {w.notes && (
                        <Box sx={{ mt: 1, p: 1, borderRadius: '8px', background: 'rgba(200,197,255,0.06)', border: `1px solid ${C.purpleSoft}` }}>
                          <Typography sx={{ fontSize: '11px', color: C.purple, fontWeight: 700, mb: 0.25 }}>{t('workoutNotesLbl') || 'Бележка'}</Typography>
                          <Typography sx={{ fontSize: '12.5px', color: C.muted, fontStyle: 'italic', whiteSpace: 'pre-wrap' }}>{w.notes}</Typography>
                        </Box>
                      )}
                    </>
                  )}
                </Paper>
              ))}
            </Box>
          )}
        </Box>
      )}

      {/* ══════ Tab 1: Профил ══════ */}
      {tab === 1 && (() => {
        // Weight data
        // Use parseDate — DD.MM.YYYY strings sort WRONG lexicographically
        // (e.g. "30.03.2026" > "18.04.2026" because '3' > '1' as first char,
        // putting March after April and picking the wrong last entry).
        const wLogs = [...(client.weightLogs || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date))
        const lastWeight = wLogs.length > 0 ? wLogs[wLogs.length - 1] : null
        const sparkData = wLogs.slice(-10).map(w => Number(w.weight))

        // Steps data (last 7 days)
        const stepsMap = {}
        ;(client.stepsLogs || []).forEach(s => { stepsMap[s.date] = Number(s.steps) || 0 })
        const stepsLast7 = last7.map(d => ({ date: d, value: stepsMap[d] || 0 }))
        const stepsWithData = stepsLast7.filter(s => s.value > 0)
        const avgSteps = stepsWithData.length > 0 ? Math.round(stepsWithData.reduce((s, x) => s + x.value, 0) / stepsWithData.length) : 0
        const dayNames = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']
        const barData = stepsLast7.map(s => {
          const dt = parseDate(s.date)
          const dow = dt.getDay() === 0 ? 6 : dt.getDay() - 1
          return { value: s.value, label: dayNames[dow] }
        })

        // Plan type label
        const planLabel = !plan ? null
          : plan.plan_type === 'unlimited' ? 'Unlimited'
          : `${plan.credits_total} ${t('sessionsLbl') || 'sessions'}`

        return (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, animation: `fadeInUp 0.22s ${EASE.decelerate} both` }}>

            <ExerciseTests clientId={client.id} coachName={auth?.name} />

            {/* ── 1. Оставащи сесии ── */}
            <Paper sx={{ p: 2.5, border: `1px solid ${C.border}`, borderRadius: '16px' }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.6px' }}>
                  {t('remainingSessionsLbl')}
                </Typography>
                {planLabel && (
                  <Box sx={{ px: 1, py: '2px', borderRadius: '6px', background: C.accentSoft, border: `1px solid ${C.primaryA20}` }}>
                    <Typography sx={{ fontSize: '10px', fontWeight: 700, color: C.text }}>{planLabel}</Typography>
                  </Box>
                )}
              </Box>

              {/* Credits display / edit */}
              {editCredits !== null && plan && plan.plan_type !== 'unlimited' ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                  <TextField type="number" size="small" value={editCredits}
                    onChange={e => setEditCredits(e.target.value)}
                    inputProps={{ min: 0, max: plan.credits_total || 99 }}
                    sx={{ width: 80, '& .MuiInputBase-input': { fontSize: '15px', p: '8px 12px', color: C.text }, '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}
                  />
                  <Typography sx={{ fontSize: '13px', color: C.muted }}>/ {plan.credits_total} {t('usedLbl') || 'използвани'}</Typography>
                  <IconButton size="small" onClick={async () => { await adjustCredits(plan.id, Number(editCredits)); setEditCredits(null) }}
                    sx={{ color: C.primary }}><CheckIcon sx={{ fontSize: 18 }} /></IconButton>
                </Box>
              ) : (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                  <Typography sx={{ fontSize: '36px', fontWeight: 800, color: C.text, lineHeight: 1, fontFamily: "'MontBlanc', sans-serif" }}>
                    {!plan ? '—' : plan.plan_type === 'unlimited' ? '∞' : `${remCred} / ${plan.credits_total}`}
                  </Typography>
                  {isCoach && plan && plan.plan_type !== 'unlimited' && (
                    <IconButton size="small" onClick={() => setEditCredits(plan.credits_used || 0)}
                      sx={{ color: C.muted, ml: 0.5 }}><EditIcon sx={{ fontSize: 14 }} /></IconButton>
                  )}
                </Box>
              )}

              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography sx={{ fontSize: '13px', color: C.muted }}>{t('nextSessionLbl')}</Typography>
                  <Typography sx={{ fontSize: '14px', fontWeight: 700, color: nextSlot ? C.text : C.muted }}>
                    {nextSlot ? `${nextSlot.slot.slot_date} · ${nextSlot.slot.start_time?.slice(0, 5)}` : '—'}
                  </Typography>
                </Box>
                {plan && (
                  editValidTo !== null ? (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Typography sx={{ fontSize: '13px', color: C.muted, flexShrink: 0 }}>{t('validToLbl') || 'Валиден до'}</Typography>
                      <TextField type="date" size="small" value={editValidTo}
                        onChange={e => setEditValidTo(e.target.value)}
                        sx={{ flex: 1, '& .MuiInputBase-input': { fontSize: '13px', p: '6px 10px', color: C.text }, '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border }, '& .MuiInputBase-input::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' } }}
                      />
                      <IconButton size="small" onClick={async () => { await extendPlan(plan.id, editValidTo); setEditValidTo(null) }}
                        sx={{ color: C.primary }}><CheckIcon sx={{ fontSize: 18 }} /></IconButton>
                    </Box>
                  ) : (
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Typography sx={{ fontSize: '13px', color: C.muted }}>{t('validToLbl') || 'Валиден до'}</Typography>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <Typography sx={{ fontSize: '14px', fontWeight: 700, color: C.text }}>
                          {fmtValidTo(plan, lang)}
                        </Typography>
                        {isCoach && (
                          <IconButton size="small" onClick={() => setEditValidTo(effectiveValidTo(plan) || '')}
                            sx={{ color: C.muted }}><EditIcon sx={{ fontSize: 14 }} /></IconButton>
                        )}
                      </Box>
                    </Box>
                  )
                )}
              </Box>
            </Paper>

            {/* ── 2. Тегло ── */}
            <Paper onClick={() => setSubView('weight')} sx={{ p: 2.5, border: `1px solid ${C.border}`, borderRadius: '16px', cursor: 'pointer', '&:hover': { borderColor: C.purple } }}>
              <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.6px', mb: 1.5 }}>
                {t('weightHistoryLbl')}
              </Typography>
              {!lastWeight ? (
                <Typography sx={{ fontSize: '13px', color: C.muted }}>{t('noWeightLbl')}</Typography>
              ) : (
                <>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, mb: 1.5 }}>
                    <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1 }}>
                      <Typography sx={{ fontSize: '36px', fontWeight: 800, color: C.purple, lineHeight: 1, fontFamily: "'MontBlanc', sans-serif" }}>
                        {fmt1(lastWeight.weight)}
                      </Typography>
                      <Typography sx={{ fontSize: '15px', fontWeight: 600, color: C.muted, mb: '3px' }}>
                        {t('kgUnit')}
                      </Typography>
                    </Box>
                    {sparkData.length >= 2 && (
                      <Sparkline data={sparkData} width={160} height={40} color={C.purple} />
                    )}
                  </Box>
                  <Typography sx={{
                    fontSize: '14px', fontWeight: 700,
                    color: weeklyRate === null ? C.muted : weeklyRate < 0 ? C.purple : weeklyRate > 0 ? C.orange : C.muted,
                  }}>
                    {weeklyRate !== null ? `${weeklyRate > 0 ? '+' : ''}${fmt1(weeklyRate)} ${t('kgWeek')}` : '—'}
                  </Typography>
                </>
              )}
            </Paper>

            {/* ── 3. Хранителен дневник (последни 7 дни) ── */}
            <Paper sx={{ p: 2.5, border: `1px solid ${C.border}`, borderRadius: '16px' }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.6px' }}>
                  {t('foodDiaryLbl')}
                </Typography>
                {editingTargets ? (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    <TextField size="small" type="number"
                      value={editingTargets.cal}
                      onChange={e => setEditingTargets(p => ({ ...p, cal: e.target.value }))}
                      inputProps={{ min: 500, max: 10000, style: { padding: '3px 6px', fontSize: '12px', width: '50px', color: C.text } }}
                      sx={{ '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}
                    />
                    <Typography sx={{ fontSize: '11px', color: C.muted }}>kcal</Typography>
                    <TextField size="small" type="number"
                      value={editingTargets.prot}
                      onChange={e => setEditingTargets(p => ({ ...p, prot: e.target.value }))}
                      inputProps={{ min: 10, max: 500, style: { padding: '3px 6px', fontSize: '12px', width: '40px', color: C.text } }}
                      sx={{ '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}
                    />
                    <Typography sx={{ fontSize: '11px', color: C.muted }}>{t('gUnit')}</Typography>
                    <IconButton size="small" onClick={async () => {
                      await updateClientTargets(client.id, Number(editingTargets.cal), Number(editingTargets.prot))
                      setEditingTargets(null)
                    }} sx={{ color: C.primary, p: 0.25 }}>
                      <RestaurantIcon sx={{ fontSize: 14 }} />
                    </IconButton>
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Typography sx={{ fontSize: '12px', color: C.muted }}>
                      {client.calorieTarget} kcal · {client.proteinTarget}{t('gUnit')}
                    </Typography>
                    {isCoach && (
                      <IconButton size="small"
                        onClick={() => setEditingTargets({ cal: client.calorieTarget, prot: client.proteinTarget })}
                        sx={{ color: C.muted, opacity: 0.5, p: 0.25, '&:hover': { opacity: 1, color: C.purple } }}>
                        <EditIcon sx={{ fontSize: 13 }} />
                      </IconButton>
                    )}
                  </Box>
                )}
              </Box>
              {[...last7].reverse().map((date, i) => {
                const hasMeals = !!mealsByDate[date]
                const dayStr = parseDate(date).toLocaleDateString('bg-BG', { day: 'numeric', month: 'short', weekday: 'short' })
                return (
                  <Box key={date}
                    onClick={() => hasMeals && setMealDayDlg(date)}
                    sx={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      py: '8px',
                      borderBottom: i < 6 ? `1px solid ${C.border}` : 'none',
                      opacity: hasMeals ? 1 : 0.45,
                      cursor: hasMeals ? 'pointer' : 'default',
                      borderRadius: '8px', mx: -1, px: 1,
                      transition: 'background 0.15s',
                      '&:hover': hasMeals ? { background: 'rgba(255,255,255,0.035)' } : {},
                    }}>
                    <Typography sx={{ fontSize: '13px', color: hasMeals ? C.text : C.muted, fontWeight: hasMeals ? 600 : 400 }}>
                      {dayStr}
                    </Typography>
                    {hasMeals ? (
                      <Box sx={{ display: 'flex', gap: 2.5 }}>
                        <Typography sx={{ fontSize: '13px', fontWeight: 700, color: C.text }}>
                          {Math.round(mealsByDate[date].kcal)} kcal
                        </Typography>
                        <Typography sx={{ fontSize: '13px', fontWeight: 700, color: C.purple }}>
                          {Math.round(mealsByDate[date].protein)}g P
                        </Typography>
                      </Box>
                    ) : (
                      <Typography sx={{ fontSize: '13px', color: C.muted }}>—</Typography>
                    )}
                  </Box>
                )
              })}

              {/* ── Meal day detail dialog ── */}
              {mealDayDlg && mealsByDate[mealDayDlg] && (
                <Dialog open onClose={() => setMealDayDlg(null)} maxWidth="xs" fullWidth
                  PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}`, p: 0 } }}>
                  <DialogTitle sx={{ px: 3, pt: 2.5, pb: 1.5, borderBottom: `1px solid ${C.border}` }}>
                    <Typography sx={{ fontWeight: 800, fontSize: '16px', color: C.text, fontFamily: "'MontBlanc', sans-serif" }}>
                      {parseDate(mealDayDlg).toLocaleDateString('bg-BG', { weekday: 'long', day: 'numeric', month: 'long' })}
                    </Typography>
                    <Typography sx={{ fontSize: '12px', color: C.muted, mt: 0.25 }}>
                      {Math.round(mealsByDate[mealDayDlg].kcal)} kcal · {Math.round(mealsByDate[mealDayDlg].protein)}g протеин
                    </Typography>
                  </DialogTitle>
                  <DialogContent sx={{ px: 2.5, py: 1.5 }}>
                    {mealsByDate[mealDayDlg].items.map((m, idx) => (
                      <Box key={m.id || idx} sx={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        py: '9px',
                        borderBottom: idx < mealsByDate[mealDayDlg].items.length - 1
                          ? `1px solid ${C.border}` : 'none',
                      }}>
                        <Box>
                          <Typography sx={{ fontSize: '13px', fontWeight: 600, color: C.text }}>
                            {m.label}
                          </Typography>
                          <Typography sx={{ fontSize: '11px', color: C.muted }}>
                            {m.grams}g
                          </Typography>
                        </Box>
                        <Box sx={{ textAlign: 'right' }}>
                          <Typography sx={{ fontSize: '13px', fontWeight: 700, color: C.text }}>
                            {Math.round(m.kcal || 0)} kcal
                          </Typography>
                          <Typography sx={{ fontSize: '11px', color: C.purple, fontWeight: 600 }}>
                            {Math.round(m.protein || 0)}g P
                          </Typography>
                        </Box>
                      </Box>
                    ))}
                  </DialogContent>
                  <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setMealDayDlg(null)} size="small"
                      sx={{ color: C.muted, fontSize: '13px', fontWeight: 600 }}>
                      Затвори
                    </Button>
                  </DialogActions>
                </Dialog>
              )}
            </Paper>

            {/* ── 4. Средни стъпки на ден ── */}
            <Paper sx={{ p: 2.5, border: `1px solid ${C.border}`, borderRadius: '16px' }}>
              <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.6px', mb: 1.5 }}>
                {t('stepsHistoryLbl')}
              </Typography>
              {stepsWithData.length === 0 ? (
                <Typography sx={{ fontSize: '13px', color: C.muted }}>{t('noStepsLogs')}</Typography>
              ) : (
                <>
                  {/* Average + total row */}
                  <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', mb: 0.5 }}>
                    <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1 }}>
                      <Typography sx={{ fontSize: '32px', fontWeight: 800, color: C.text, lineHeight: 1, fontFamily: "'MontBlanc', sans-serif" }}>
                        {avgSteps.toLocaleString('bg-BG')}
                      </Typography>
                      <Typography sx={{ fontSize: '13px', fontWeight: 600, color: C.muted, mb: '3px' }}>
                        {t('stepsUnit')} / {t('dayLbl') || 'ден'}
                      </Typography>
                    </Box>
                  </Box>
                  {/* Total & days context */}
                  <Typography sx={{ fontSize: '11px', color: C.muted, mb: 2 }}>
                    {`Общо: ${stepsWithData.reduce((s, x) => s + x.value, 0).toLocaleString('bg-BG')} стъпки за ${stepsWithData.length} ${stepsWithData.length === 1 ? 'ден' : 'дни'} от последните 7`}
                  </Typography>
                  <MiniBarChart data={barData} width={240} height={72} color={C.purple} showValues />
                </>
              )}
            </Paper>
          </Box>
        )
      })()}
    </>
  )
}

// ─── Client / tracker view ────────────────────────────────────────
function DashboardClient({ isCoachView = false }) {
  const { client, auth, t, setView, viewingCoach, feedPosts, postReactions, postComments, markFeedSeen, setPendingProgressTab, deleteClient, logout, dismissBadge } = useApp()
  const { slots, myBookings, myPlan, bookingBusy, loadSlots, loadMyBookings, loadMyPlan, cancelBookingForSlot } = useBooking()

  const [tab, setTab] = useState(0)
  const [showDeleteAccount,      setShowDeleteAccount]      = useState(false)
  const [deletingAccount,        setDeletingAccount]        = useState(false)
  const [deleteConfirmPassword,  setDeleteConfirmPassword]  = useState('')
  const [deleteError,            setDeleteError]            = useState('')
  const [showViberPopup,         setShowViberPopup]         = useState(false)

  // One-time Viber group invite — shown once per client, the first time they
  // have an active plan. Dismissing (either button) marks it seen for good.
  useEffect(() => {
    if (isCoachView || auth.role !== 'client') return
    if (isPlanActive(myPlan) && !(client?.dismissedBadges || []).includes('viber_popup_seen')) {
      setShowViberPopup(true)
    }
  }, [isCoachView, auth.role, myPlan, client?.dismissedBadges])

  // Load booking data for client (not in coach-viewing-own-tracker mode)
  useEffect(() => {
    if (!isCoachView && auth.id) {
      loadSlots()
      loadMyBookings(auth.id)
      loadMyPlan(auth.id)
    }
  }, [isCoachView, auth.id]) // eslint-disable-line

  const title = isCoachView
    ? (viewingCoach === auth.name ? t('myTrackerTitle') : `${client.name} — ${t('trackerLabel')}`)
    : `${t('greeting')}, ${client.name}`

  // Current week bounds (Mon–Sun)
  const now = new Date()
  const dayOfWeek = now.getDay() === 0 ? 6 : now.getDay() - 1
  const weekStart = new Date(now); weekStart.setDate(now.getDate() - dayOfWeek)
  const weekEnd   = new Date(weekStart); weekEnd.setDate(weekStart.getDate() + 6)
  const weekStartStr = weekStart.toISOString().slice(0, 10)
  const weekEndStr   = weekEnd.toISOString().slice(0, 10)

  // Recorded workouts this week
  const weekWorkouts = (client.workouts || []).filter(w => w.date >= weekStartStr && w.date <= weekEndStr)

  // ── Daily streak (food OR weight OR steps) ──
  const streak = (() => {
    const mealDates   = new Set((client.meals      || []).map(m => m.date))
    const weightDates = new Set((client.weightLogs || []).map(w => w.date))
    const stepsDates  = new Set((client.stepsLogs  || []).map(s => s.date))
    let count = 0
    const now = new Date()
    for (let i = 0; i < 365; i++) {
      const d = new Date(now)
      d.setDate(now.getDate() - i)
      const dd = String(d.getDate()).padStart(2, '0')
      const mm = String(d.getMonth() + 1).padStart(2, '0')
      const yyyy = d.getFullYear()
      const key = `${dd}.${mm}.${yyyy}`
      if (mealDates.has(key) || weightDates.has(key) || stepsDates.has(key)) count++
      else break
    }
    return count
  })()

  // ─── Coach tracker view (with tabs) ───
  if (isCoachView) {
    return (
      <>
        <Box sx={{
          display: 'flex', alignItems: 'center', gap: 1,
          mb: 2, px: 2, py: 1, borderRadius: '10px',
          background: viewingCoach === auth.name
            ? 'linear-gradient(135deg, rgba(170,169,205,0.12) 0%, rgba(170,169,205,0.06) 100%)'
            : 'rgba(200,197,255,0.08)',
          border: `1px solid ${viewingCoach === auth.name ? 'rgba(170,169,205,0.25)' : 'rgba(200,197,255,0.2)'}`,
          animation: 'fadeIn 0.2s ease',
        }}>
          <Box sx={{ width: 8, height: 8, borderRadius: '50%', background: viewingCoach === auth.name ? C.primary : C.purple, flexShrink: 0 }} />
          <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.purple }}>
            {viewingCoach === auth.name ? t('viewingOwnTracker') : `${t('viewingClient')}: ${client.name}`}
          </Typography>
        </Box>

        <Box sx={{ mb: 2.5, animation: `fadeInUp 0.22s ${EASE.decelerate} both`, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Typography variant="h2" sx={{ mb: 0.5 }}>{title}</Typography>
          <Box sx={{
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            px: 1.5, py: 1, borderRadius: '14px',
            background: streak > 0
              ? 'linear-gradient(135deg, rgba(255,180,0,0.12) 0%, rgba(255,100,0,0.08) 100%)'
              : 'rgba(255,255,255,0.03)',
            border: streak > 0 ? '1px solid rgba(255,160,0,0.3)' : `1px solid ${C.border}`,
            minWidth: 56, flexShrink: 0,
          }}>
            <Typography sx={{ fontSize: '9px', fontWeight: 700, color: streak > 0 ? 'rgba(255,180,0,0.6)' : C.muted, textTransform: 'uppercase', letterSpacing: '0.5px', mb: 0.25 }}>
              Runstreak
            </Typography>
            <Typography sx={{ fontSize: '22px', fontWeight: 900, lineHeight: 1, color: streak > 0 ? '#FFB300' : C.muted, fontFamily: "'MontBlanc', sans-serif" }}>
              {streak}
            </Typography>
            <Typography sx={{ fontSize: '8px', fontWeight: 700, color: streak > 0 ? 'rgba(255,180,0,0.6)' : C.muted, textTransform: 'uppercase', letterSpacing: '0.4px', mt: 0.25 }}>
              {streak === 1 ? 'ден подред' : 'дни подред'}
            </Typography>
          </Box>
        </Box>

        <Tabs
          value={tab}
          onChange={(_, v) => setTab(v)}
          sx={{
            mb: 2.5,
            '& .MuiTabs-indicator': { background: C.primary },
            '& .MuiTab-root': { color: C.muted, fontSize: '13.5px', fontWeight: 600, textTransform: 'none', minWidth: 0, px: 1.75, py: 1 },
            '& .Mui-selected': { color: `${C.purple} !important` },
            borderBottom: `1px solid ${C.border}`,
          }}
        >
          <Tab label={t('tabWorkouts')} />
          <Tab label={t('tabProgress')} />
        </Tabs>

        {tab === 0 && (
          isCoachView ? (
            <ClientWorkout />
          ) : (
            <Paper sx={{ p: 2.25, mb: 2.5, border: `1px solid ${C.border}`, borderRadius: '16px' }}>
              <Typography variant="h3" sx={{ mb: 1.5 }}>{t('workoutsThisWeekLbl')}</Typography>
              {weekWorkouts.length === 0 ? (
                <Typography sx={{ color: C.muted, fontSize: '13px' }}>{t('noWorkoutsWeekLbl')}</Typography>
              ) : weekWorkouts.map((w, i) => (
                <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: '8px',
                  borderBottom: i < weekWorkouts.length - 1 ? `1px solid ${C.border}` : 'none' }}>
                  <Typography sx={{ color: C.muted, fontSize: '13px', minWidth: '92px' }}>{w.date}</Typography>
                  {w.category && (
                    <Chip label={t(w.category)} size="small" sx={{ background: C.purpleSoft, color: C.purple, fontSize: '11.5px', fontWeight: 600 }} />
                  )}
                  <Typography sx={{ color: C.muted, fontSize: '12px', ml: 'auto' }}>{w.items?.length || 0} {t('exercisesLbl')}</Typography>
                </Box>
              ))}
            </Paper>
          )
        )}

        {tab === 1 && (
          <Box sx={{ animation: `fadeInUp 0.22s ${EASE.decelerate} both` }}>
            <FoodTracker />
            <Box sx={{ mt: 2.5 }}>
              <WeightTracker />
            </Box>
          </Box>
        )}
      </>
    )
  }

  // ─── Client dashboard (no tabs) ───
  const isMobile = window.innerWidth < 640
  const today = isoToday()
  const showBooking = hasModule(auth.modules, 'booking_access')

  // Free user = self-registered, no paid modules unlocked yet
  const isFreeUser = !isCoachView
    && !hasModule(auth.modules, 'program_access')
    && !hasModule(auth.modules, 'studio_access')
    && !hasModule(auth.modules, 'booking_access')

  const nextSession = showBooking ? (myBookings || [])
    .filter(b => b.status === 'active')
    .map(b => ({ booking: b, slot: (slots || []).find(s => s.id === b.slot_id) }))
    .filter(({ slot }) => slot && slot.slot_date >= today && slot.status !== 'cancelled')
    .sort((a, b) => (a.slot.slot_date + a.slot.start_time).localeCompare(b.slot.slot_date + b.slot.start_time))[0] || null
    : null

  const credits  = myPlan ? (myPlan.plan_type === 'unlimited' ? null : creditsRemaining(myPlan)) : null
  const daysLeft = myPlan ? daysUntilExpiry(myPlan) : null
  const planColor = !myPlan ? '#F87171'
    : (credits !== null && credits <= 2) || (daysLeft !== null && daysLeft <= 3) ? '#F87171'
    : (credits !== null && credits <= 4) || (daysLeft !== null && daysLeft <= 7) ? '#FB923C'
    : C.purple

  function bgDate(iso) {
    if (!iso) return ''
    return new Date(iso + 'T00:00:00').toLocaleDateString('bg-BG', { weekday: 'short', day: 'numeric', month: 'short' })
  }

  return (
    <>
      <ReminderBanners />

      {/* ── Greeting + Streak ── */}
      <Box sx={{ mb: 2, animation: `fadeInUp 0.22s ${EASE.decelerate} both`, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Box>
          <Typography variant="h2" sx={{ mb: 0.5 }}>{title}</Typography>
          <Typography sx={{ color: C.muted, fontSize: '14px' }}>{t('yourProgress')}</Typography>
        </Box>
        {/* Studio manager quick-contact — the fastest way to a real person
            when something needs a human (payment, a plan question, a
            schedule issue). Replaces the runstreak card in this slot.
            The photo is served from this app's own public/ (BASE_URL), not
            the marketing site's /images/ — a relative hop out of /app/ broke
            on mobile, and that 3.3 MB original was absurd for a 48px avatar. */}
        <Box sx={{
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          px: 1.75, py: 1.5, borderRadius: '16px',
          background: 'rgba(255,255,255,0.03)',
          border: `1px solid ${C.border}`,
          minWidth: 104, flexShrink: 0,
        }}>
          <Box
            component="img"
            src={`${import.meta.env.BASE_URL}elina.jpg`}
            alt="Елина — студио мениджър"
            sx={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', mb: 0.75, border: `1px solid ${C.border}` }}
          />
          <Typography sx={{
            fontSize: '11px', fontWeight: 700, color: C.text,
            letterSpacing: '0.2px', lineHeight: 1.2,
          }}>
            Елина
          </Typography>
          <Typography sx={{
            fontSize: '8.5px', fontWeight: 600, color: C.muted,
            textTransform: 'uppercase', letterSpacing: '0.4px', mb: 0.75,
          }}>
            {t('studioManagerLbl') || 'Студио мениджър'}
          </Typography>
          <Button
            component="a"
            href="viber://chat?number=%2B359877842924"
            size="small"
            sx={{
              fontSize: '11px', fontWeight: 700, minWidth: 0, px: 1.75, py: 0.5,
              borderRadius: '100px', background: C.primary, color: '#0f1c11',
              textTransform: 'none', lineHeight: 1.4, whiteSpace: 'nowrap',
              '&:hover': { background: C.primaryHover },
            }}
          >
            {t('contactBtn') || 'Свържи се'}
          </Button>
        </Box>
      </Box>

      {/* ── Plan status: type, paid/unpaid, remaining credits ── */}
      {myPlan && (
        <Box sx={{
          mb: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: 'wrap', gap: 1, px: 1.75, py: 1.25, borderRadius: '12px',
          background: 'rgba(255,255,255,0.03)', border: `1px solid ${C.border}`,
        }}>
          <Typography sx={{ fontSize: '13px', color: C.text }}>
            {t('hasActivePlan') || 'Активен план'}: <strong>{planLabel(myPlan.plan_type, t)}</strong>
            {myPlan.plan_type !== 'unlimited' && ` · ${credits} ${t('creditsLeft') || 'оставащи'}`}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {myPlan.price > 0 && (
              <Typography sx={{ fontSize: '13px', fontWeight: 700, color: C.text }}>
                {myPlan.price} €
              </Typography>
            )}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.25, borderRadius: '100px',
              background: myPlan.is_paid ? 'rgba(74,222,128,0.1)' : 'rgba(248,113,113,0.1)',
              border: `1px solid ${myPlan.is_paid ? 'rgba(74,222,128,0.25)' : 'rgba(248,113,113,0.25)'}` }}>
              <Box sx={{ width: 6, height: 6, borderRadius: '50%', background: myPlan.is_paid ? C.primary : '#F87171' }} />
              <Typography sx={{ fontSize: '11px', fontWeight: 700, color: myPlan.is_paid ? C.primary : '#F87171' }}>
                {myPlan.is_paid ? (t('paidLbl') || 'Платен') : (t('unpaidLbl') || 'Неплатен')}
              </Typography>
            </Box>
          </Box>
        </Box>
      )}

      {/* ── SYNRG ONLINE upgrade banner (free users only) ── */}
      {isFreeUser && (
        <Box sx={{
          mb: 2,
          px: 2, py: 1.5,
          borderRadius: '14px',
          background: 'linear-gradient(135deg, rgba(196,233,191,0.07) 0%, rgba(170,169,205,0.04) 100%)',
          border: '1px solid rgba(196,233,191,0.18)',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5,
          animation: `fadeInUp 0.25s ${EASE.decelerate} 0.05s both`,
        }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: '13px', fontWeight: 800, color: C.primary, letterSpacing: '0.4px', mb: 0.25 }}>
              {t('upgradeOnlineBanner')}
            </Typography>
            <Typography sx={{ fontSize: '11px', color: C.muted, lineHeight: 1.4 }}>
              {t('upgradeOnlineDesc')}
            </Typography>
          </Box>
          <Button
            onClick={() => setView('programs')}
            size="small"
            variant="outlined"
            sx={{
              flexShrink: 0,
              fontSize: '12px', fontWeight: 800,
              color: C.primary, borderColor: 'rgba(196,233,191,0.35)',
              borderRadius: '8px', px: 1.5, py: 0.75, textTransform: 'none',
              whiteSpace: 'nowrap',
              '&:hover': { background: 'rgba(196,233,191,0.08)', borderColor: 'rgba(196,233,191,0.6)' },
            }}
          >
            {t('upgradeSeeBtn')}
          </Button>
        </Box>
      )}

      {/* ── Action buttons (compact) ── */}
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 1 }}>
        {[
          hasModule(auth.modules, 'nutrition_tracking') && { key: 'food', view: 'food', color: '#5EC6D0', Icon: RestaurantIcon, label: t('addFoodBtn') },
          hasModule(auth.modules, 'weight_tracking') && { key: 'weight', view: 'weight', color: '#C8C5FF', Icon: MonitorWeightIcon, label: t('addWeightBtn') },
          (hasModule(auth.modules, 'nutrition_tracking') || hasModule(auth.modules, 'weight_tracking')) && { key: 'steps', view: 'steps', color: '#FFD070', Icon: DirectionsWalkIcon, label: t('addStepsBtn') },
          (hasModule(auth.modules, 'nutrition_tracking') || hasModule(auth.modules, 'weight_tracking')) && { key: 'water', view: 'water', color: '#6EC6E8', Icon: WaterDropIcon, label: t('addWaterBtn') },
          { key: 'workout', view: 'workout', color: '#A78BFA', Icon: FitnessCenterIcon, label: t('addWorkoutBtn') },
          (() => {
            // Coaches/admins always have recipes access; from "Моят тракер" this
            // is their entry point now that Рецепти left the staff bottom nav.
            const recipesUnlocked = isCoachView
              || hasModule(auth.modules, 'program_access') || hasModule(auth.modules, 'training_plan_access')
            return {
              key: 'recipes',
              view: 'recipes',
              color: recipesUnlocked ? '#F97316' : '#5a6e5a',
              Icon: MenuBookIcon,
              label: 'Рецепти',
              isLocked: !recipesUnlocked,
            }
          })(),
          // Clients land on the Хранителен план chooser here; coaches still get
          // the read-only habit curriculum, which is what "Задачи" means to them.
          { key: 'tasks', view: 'tasks', color: '#F87171', Icon: AssignmentIcon,
            label: auth.role === 'client' ? t('navNutritionPlan') : t('navTasks') },
        ].filter(Boolean).map(({ key, view, color, Icon, label, badge, isLocked }) => (
          <Paper key={key} onClick={() => {
            if (isLocked) { setView('programs'); return }
            setView(view)
          }}
            sx={{
              p: '10px 6px', borderRadius: '12px', cursor: 'pointer',
              border: `1px solid ${color}25`,
              background: `linear-gradient(145deg, ${color}0A 0%, var(--c-cardDeep) 100%)`,
              transition: `all 0.2s ${EASE.standard}`,
              '&:hover': { transform: 'translateY(-1px)', borderColor: `${color}50` },
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.75, textAlign: 'center',
              position: 'relative',
            }}>
            <Box sx={{
              width: 36, height: 36, borderRadius: '10px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: `${color}28`, border: `1.5px solid ${color}70`,
              position: 'relative',
            }}>
              <Icon sx={{ fontSize: 18, color }} />
              {badge > 0 && (
                <Box sx={{
                  position: 'absolute', top: -5, right: -5,
                  width: 16, height: 16, borderRadius: '50%',
                  background: '#F87171', color: '#fff',
                  fontSize: '9px', fontWeight: 800,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {badge}
                </Box>
              )}
              {isLocked && (
                <Box sx={{
                  position: 'absolute', bottom: -4, right: -4,
                  width: 16, height: 16, borderRadius: '5px',
                  background: '#FFB800',
                  boxShadow: '0 0 6px rgba(255,184,0,0.55)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <svg width="8" height="9" viewBox="0 0 6 8" fill="none">
                    <rect x="0.5" y="3.5" width="5" height="4" rx="1" fill="#1a1200" />
                    <path d="M1.5 3.5V2.5a1.5 1.5 0 0 1 3 0v1" stroke="#1a1200" strokeWidth="1.3" strokeLinecap="round" />
                  </svg>
                </Box>
              )}
            </Box>
            <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.text, lineHeight: 1.2 }}>
              {label}
            </Typography>
          </Paper>
        ))}
      </Box>

      {/* ── Recipe preview ── */}
      {false && !isCoachView && (
        <Box sx={{ mt: 2.5 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.25 }}>
            <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.6px' }}>
              Не знаеш какво да хапнеш?
            </Typography>
            <Button size="small" onClick={() => setView('recipes')}
              sx={{ fontSize: '11px', color: C.primary, p: '2px 8px', minWidth: 0, textTransform: 'none' }}>
              Виж всички →
            </Button>
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
            {[
              { name: 'Омлет с домати', kcal: Math.round(360 * ((client.calorieTarget || 2000) / 2000)), cat: 'Закуска', color: '#FFD070' },
              { name: 'Пилешко с ориз', kcal: Math.round(480 * ((client.calorieTarget || 2000) / 2000)), cat: 'Обяд', color: '#5EC6D0' },
            ].map(r => (
              <Paper key={r.name} onClick={() => setView('recipes')} sx={{
                p: 1.5, borderRadius: '12px', cursor: 'pointer',
                border: `1px solid ${C.border}`,
                background: 'rgba(255,255,255,0.02)',
                '&:hover': { borderColor: 'rgba(196,233,191,0.25)', transform: 'translateY(-1px)' },
                transition: `all 0.15s ${EASE.standard}`,
              }}>
                <Chip label={r.cat} size="small" sx={{ mb: 0.75, height: 18, fontSize: '10px', fontWeight: 700, color: r.color, background: `${r.color}15`, border: `1px solid ${r.color}30` }} />
                <Typography sx={{ fontSize: '13px', fontWeight: 700, color: C.text, lineHeight: 1.3, mb: 0.5 }}>{r.name}</Typography>
                <Typography sx={{ fontSize: '12px', color: '#F97316', fontWeight: 700 }}>{r.kcal} kcal</Typography>
              </Paper>
            ))}
          </Box>
        </Box>
      )}

      {/* ── Community preview ── */}
      {!isCoachView && feedPosts.filter(p => p.author_name !== auth.name).length > 0 && (
        <Box sx={{ mt: 2.5 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.25 }}>
            <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.6px' }}>
              {t('communityLbl') || 'Общност'}
            </Typography>
            <Button size="small" onClick={() => { markFeedSeen(); setPendingProgressTab('feed'); setView('progress') }}
              sx={{ fontSize: '11px', color: C.primary, p: '2px 8px', minWidth: 0, textTransform: 'none' }}>
              {t('seeAllLbl') || 'Виж всички'} →
            </Button>
          </Box>
          {feedPosts
            .filter(p => p.author_name !== auth.name)
            .slice(0, 3)
            .map(post => {
              const reactions = postReactions.filter(r => r.post_id === post.id).length
              const comments  = postComments.filter(c => c.post_id === post.id).length
              return (
                <Paper key={post.id} onClick={() => { markFeedSeen(); setPendingProgressTab('feed'); setView('progress') }}
                  sx={{
                    p: 1.5, mb: 1, borderRadius: '12px', cursor: 'pointer',
                    border: `1px solid ${C.border}`,
                    background: 'rgba(255,255,255,0.02)',
                    '&:hover': { borderColor: C.primaryA20, background: 'rgba(170,169,205,0.05)' },
                    transition: `all 0.15s ${EASE.standard}`,
                  }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
                    <Box sx={{
                      width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
                      background: C.primaryA20,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      <Typography sx={{ fontSize: '11px', fontWeight: 800, color: C.primary }}>
                        {post.author_name?.[0]?.toUpperCase()}
                      </Typography>
                    </Box>
                    <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.text }}>
                      {post.author_name}
                    </Typography>
                  </Box>
                  <Typography sx={{
                    fontSize: '13px', color: C.text, lineHeight: 1.4,
                    overflow: 'hidden', display: '-webkit-box',
                    WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                  }}>
                    {post.content}
                  </Typography>
                  {(reactions > 0 || comments > 0) && (
                    <Box sx={{ display: 'flex', gap: 1.5, mt: 0.75 }}>
                      {reactions > 0 && <Typography sx={{ fontSize: '11px', color: C.muted }}>{reactions} реакции</Typography>}
                      {comments  > 0 && <Typography sx={{ fontSize: '11px', color: C.muted }}>{comments} коментара</Typography>}
                    </Box>
                  )}
                </Paper>
              )
            })}
        </Box>
      )}

      {/* ── Premium locked teaser (free users only) ── */}
      {isFreeUser && (
        <Box sx={{ mt: 3 }}>
          <Typography sx={{ fontSize: '11px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.7px', mb: 1.25 }}>
            {t('upgradeOnlineBanner')}
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>

            {/* Card 1 — Online programs */}
            <Paper
              onClick={() => setView('programs')}
              sx={{
                p: 2, borderRadius: '14px', cursor: 'pointer',
                border: '1px solid rgba(196,233,191,0.15)',
                background: 'linear-gradient(145deg, rgba(196,233,191,0.04) 0%, rgba(0,0,0,0) 100%)',
                position: 'relative', overflow: 'hidden',
                transition: `all 0.18s ${EASE.standard}`,
                '&:hover': { borderColor: 'rgba(196,233,191,0.35)', transform: 'translateY(-1px)' },
              }}
            >
              {/* Lock badge */}
              <Box sx={{
                position: 'absolute', top: 8, right: 8,
                width: 20, height: 20, borderRadius: '6px',
                background: 'rgba(0,0,0,0.5)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <svg width="10" height="12" viewBox="0 0 10 12" fill="none">
                  <rect x="1" y="5" width="8" height="7" rx="1.5" fill="rgba(255,255,255,0.5)" />
                  <path d="M2.5 5V3.5a2.5 2.5 0 0 1 5 0V5" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </Box>
              <Typography sx={{ fontSize: '13px', fontWeight: 800, color: C.text, mb: 0.5, pr: 2.5 }}>
                {t('lockedPrograms')}
              </Typography>
              <Typography sx={{ fontSize: '11px', color: C.muted, lineHeight: 1.45 }}>
                {t('lockedProgramsDesc')}
              </Typography>
            </Paper>

            {/* Card 2 — Studio */}
            <Paper
              onClick={() => window.open('../studio.html', '_blank')}
              sx={{
                p: 2, borderRadius: '14px', cursor: 'pointer',
                border: '1px solid rgba(170,169,205,0.15)',
                background: 'linear-gradient(145deg, rgba(170,169,205,0.04) 0%, rgba(0,0,0,0) 100%)',
                position: 'relative', overflow: 'hidden',
                transition: `all 0.18s ${EASE.standard}`,
                '&:hover': { borderColor: 'rgba(170,169,205,0.35)', transform: 'translateY(-1px)' },
              }}
            >
              {/* Lock badge */}
              <Box sx={{
                position: 'absolute', top: 8, right: 8,
                width: 20, height: 20, borderRadius: '6px',
                background: 'rgba(0,0,0,0.5)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <svg width="10" height="12" viewBox="0 0 10 12" fill="none">
                  <rect x="1" y="5" width="8" height="7" rx="1.5" fill="rgba(255,255,255,0.5)" />
                  <path d="M2.5 5V3.5a2.5 2.5 0 0 1 5 0V5" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </Box>
              <Typography sx={{ fontSize: '13px', fontWeight: 800, color: C.text, mb: 0.5, pr: 2.5 }}>
                {t('lockedStudio')}
              </Typography>
              <Typography sx={{ fontSize: '11px', color: C.muted, lineHeight: 1.45 }}>
                {t('lockedStudioDesc')}
              </Typography>
            </Paper>

          </Box>
        </Box>
      )}

      {/* ── My Invoices (clients only) ── */}
      {!isCoachView && (
        <Box sx={{ mt: 4 }}>
          <MyInvoicesSection />
        </Box>
      )}

      {/* ── Delete account (clients only, not coach-view) ── */}
      {!isCoachView && (
        <Box sx={{ mt: 4, pt: 2.5, borderTop: `1px solid ${C.border}` }}>
          <Button
            onClick={() => setShowDeleteAccount(true)}
            size="small"
            sx={{
              color: C.muted,
              fontSize: '12px',
              fontWeight: 600,
              textTransform: 'none',
              opacity: 0.6,
              '&:hover': { color: '#F87171', opacity: 1 },
            }}
          >
            {t('deleteMyAccount')}
          </Button>
        </Box>
      )}

      {/* Delete account confirmation dialog — GDPR Art. 17 (Right to be Forgotten) */}
      <Dialog
        open={showDeleteAccount}
        onClose={() => !deletingAccount && setShowDeleteAccount(false)}
        maxWidth="xs"
        fullWidth
        PaperProps={{ sx: { borderRadius: '20px' } }}
      >
        <DialogTitle sx={{ fontWeight: 800, fontSize: '17px', pb: 1 }}>
          {t('deleteAccountTitle')}
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '14px', color: C.muted, lineHeight: 1.6, mb: 2 }}>
            {t('deleteAccountConfirm')}
          </Typography>
          <Typography sx={{ fontSize: '12px', color: C.muted, mb: 1 }}>
            Въведи паролата си за потвърждение:
          </Typography>
          <TextField
            type="password"
            fullWidth
            size="small"
            value={deleteConfirmPassword || ''}
            onChange={e => setDeleteConfirmPassword(e.target.value)}
            placeholder="Парола"
            disabled={deletingAccount}
            autoComplete="current-password"
          />
          {deleteError && (
            <Typography sx={{ fontSize: '12px', color: '#F87171', mt: 1 }}>
              {deleteError}
            </Typography>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 3, pt: 0, gap: 1 }}>
          <Button
            onClick={() => { setShowDeleteAccount(false); setDeleteConfirmPassword(''); setDeleteError('') }}
            variant="outlined"
            fullWidth
            disabled={deletingAccount}
          >
            {t('cancelLbl')}
          </Button>
          <Button
            onClick={async () => {
              if (!deleteConfirmPassword) { setDeleteError('Въведи паролата си'); return }
              setDeletingAccount(true)
              setDeleteError('')
              try {
                const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
                const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY
                const res = await fetch(`${SUPABASE_URL}/functions/v1/gdpr-delete-account`, {
                  method: 'POST',
                  headers: { 'Authorization': `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
                  body: JSON.stringify({ client_id: auth.id, password: deleteConfirmPassword }),
                })
                const data = await res.json()
                if (!res.ok || !data.ok) {
                  setDeleteError(data.error === 'Invalid password' ? 'Грешна парола' : 'Грешка при изтриване — опитай пак')
                  setDeletingAccount(false)
                  return
                }
                // Success — log out
                logout()
              } catch {
                setDeleteError('Мрежова грешка — опитай пак')
                setDeletingAccount(false)
              }
            }}
            variant="contained"
            color="error"
            fullWidth
            disabled={deletingAccount || !deleteConfirmPassword}
            sx={{ fontWeight: 800 }}
          >
            {deletingAccount ? t('saving') : t('deleteAccountBtn')}
          </Button>
        </DialogActions>
      </Dialog>

      <ViberInvitePopup
        open={showViberPopup}
        onAlreadyIn={() => { setShowViberPopup(false); dismissBadge('viber_popup_seen') }}
        onJoin={() => { setShowViberPopup(false); dismissBadge('viber_popup_seen') }}
        t={t}
      />
    </>
  )
}

// ─── Portal Home (empty state — no active modules) ────────────────
function PortalHome() {
  const { auth, t } = useApp()

  const cards = [
    {
      href: '../studio.html',
      titleKey: 'portalStudioTitle',
      descKey:  'portalStudioDesc',
      gradient: 'rgba(170,169,205,0.08)',
      border:   'rgba(170,169,205,0.2)',
      color:    C.purple,
    },
    {
      href: '../remote.html',
      titleKey: 'portalRemoteTitle',
      descKey:  'portalRemoteDesc',
      gradient: 'rgba(200,197,255,0.08)',
      border:   'rgba(200,197,255,0.2)',
      color:    '#C8C5FF',
    },
    {
      href: '../index.html#cta',
      titleKey: 'portalContactTitle',
      descKey:  'portalContactDesc',
      gradient: 'rgba(255,255,255,0.04)',
      border:   C.border,
      color:    C.text,
    },
  ]

  return (
    <Box sx={{ maxWidth: 520, mx: 'auto', animation: `fadeInUp 0.22s ${EASE.decelerate} both` }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h2" sx={{ mb: 0.5 }}>
          {t('greeting')}, {auth.name}
        </Typography>
        <Typography sx={{ color: C.muted, fontSize: '14px' }}>
          {t('portalWelcome')}
        </Typography>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {cards.map(card => (
          <Paper
            key={card.titleKey}
            component="a"
            href={card.href}
            sx={{
              p: 2.5, borderRadius: '20px', textDecoration: 'none',
              border: `1px solid ${card.border}`,
              background: `linear-gradient(135deg, ${card.gradient} 0%, transparent 100%)`,
              cursor: 'pointer', transition: 'transform 0.15s',
              '&:hover': { transform: 'translateY(-2px)' },
            }}
          >
            <Typography sx={{ fontWeight: 700, fontSize: '16px', color: card.color, mb: 0.5 }}>
              {t(card.titleKey)}
            </Typography>
            <Typography sx={{ fontSize: '13px', color: C.muted }}>
              {t(card.descKey)}
            </Typography>
          </Paper>
        ))}
      </Box>
    </Box>
  )
}

// ─── Dashboard router ─────────────────────────────────────────────
export default function Dashboard() {
  const { auth, viewingCoach } = useApp()

  // Coach/Admin not in tracker mode → show coach dashboard
  if ((auth.role === 'coach' || auth.role === 'admin') && !viewingCoach) {
    return <DashboardCoach />
  }
  // Coach/Admin viewing own tracker
  if ((auth.role === 'coach' || auth.role === 'admin') && viewingCoach !== null) {
    return <DashboardClient isCoachView />
  }
  // Client with no modules → portal home
  if (!hasAnyModule(auth.modules || [])) {
    return <PortalHome />
  }
  // Client with modules → regular dashboard
  return <DashboardClient />
}

// ─── Client Schedule: 3-day booking calendar ─────────────────────
export function ClientSchedule() {
  const { auth, t, lang } = useApp()
  const {
    slots, myBookings, myPlan, bookingBusy,
    loadSlots, loadMyBookings, loadMyPlan,
    bookSlot, cancelBookingForSlot,
  } = useBooking()

  const [loaded,      setLoaded]      = useState(false)
  const [dayOffset,   setDayOffset]   = useState(0) // first day offset from today
  const [confirmSlot, setConfirmSlot] = useState(null) // slot pending free-pass confirmation
  const [lockedSlotId, setLockedSlotId] = useState(null) // slot whose lock reason is expanded (touch)

  useEffect(() => {
    if (!auth.id) return
    Promise.all([loadSlots(), loadMyBookings(auth.id), loadMyPlan(auth.id)])
      .then(() => setLoaded(true))
  }, [auth.id]) // eslint-disable-line

  const today = isoToday()

  // ── Compact header data ───────────────────────────────────────
  const rem      = myPlan ? creditsRemaining(myPlan) : 0
  const isUnlim  = myPlan?.plan_type === 'unlimited'

  const allBooked = (myBookings || [])
    .filter(b => b.status === 'active')
    .map(b => ({ booking: b, slot: (slots || []).find(s => s.id === b.slot_id) }))
    .filter(({ slot }) => slot && slot.slot_date >= today && slot.status !== 'cancelled')
    .sort((a, b) => (a.slot.slot_date + a.slot.start_time).localeCompare(b.slot.slot_date + b.slot.start_time))

  // ── 3-day grid ────────────────────────────────────────────────
  const dayDates = [
    isoDatePlusDays(dayOffset),
    isoDatePlusDays(dayOffset + 1),
    isoDatePlusDays(dayOffset + 2),
  ]

  const activeSlots = (slots || []).filter(s => s.status !== 'cancelled')
  const grouped     = groupByDate(activeSlots)

  async function handleBook(slotId) {
    return await bookSlot(slotId)
  }

  async function handleCancel(slotId, opts = {}) {
    return await cancelBookingForSlot(slotId, opts)
  }

  async function handleCancelClick(slot) {
    const check = canClientCancel(slot, myPlan)
    if (check.lateCancel) { setConfirmSlot(slot); return }
    await handleCancel(slot.id, {})
  }

  async function handleConfirmFreePass() {
    if (!confirmSlot) return
    setConfirmSlot(null)
    await handleCancel(confirmSlot.id, { useFreePass: true })
  }

  return (
    <Box>
      <Typography variant="h2" sx={{ mb: 2.5 }}>
        {t('navBookSlot')}
      </Typography>

      {/* ── Compact header: Credits + Expiry + My sessions ──────── */}
      {!myPlan && (
        <Paper sx={{ p: '14px 16px', mb: 2.5, borderRadius: '16px', border: '1px solid rgba(248,113,113,0.3)', background: 'rgba(248,113,113,0.06)' }}>
          <Typography sx={{ fontSize: '14px', color: '#F87171', fontWeight: 700 }}>{t('noPlan')}</Typography>
        </Paper>
      )}
      {myPlan && (
        <Box sx={{ mb: 2.5 }}>
          {/* Credits + Expiry side by side */}
          <Box sx={{ display: 'flex', gap: 1.5, mb: 1.5 }}>
            <Paper sx={{
              flex: 1, p: 1.75, borderRadius: '14px',
              border: `1px solid ${C.primaryA20}`,
              background: 'linear-gradient(135deg, rgba(170,169,205,0.08) 0%, rgba(170,169,205,0.04) 100%)',
              textAlign: 'center',
            }}>
              <Typography sx={{ fontSize: '30px', fontWeight: 800, color: C.text, lineHeight: 1 }}>
                {isUnlim ? '∞' : rem}
                {!isUnlim && (
                  <Box component="span" sx={{ fontSize: '13px', color: C.muted, fontWeight: 400, ml: 0.5 }}>
                    / {myPlan.credits_total}
                  </Box>
                )}
              </Typography>
              <Typography sx={{ fontSize: '11px', color: C.muted, fontWeight: 600, mt: 0.5 }}>
                {t('remainingSessionsLbl')}
              </Typography>
            </Paper>
            <Paper sx={{
              flex: 1, p: 1.75, borderRadius: '14px',
              border: `1px solid ${C.border}`,
              background: 'rgba(255,255,255,0.03)',
              textAlign: 'center',
            }}>
              <Typography sx={{ fontSize: '16px', fontWeight: 700, color: C.text, lineHeight: 1.3 }}>
                {fmtValidTo(myPlan)}
              </Typography>
              <Typography sx={{ fontSize: '11px', color: C.muted, fontWeight: 600, mt: 0.5 }}>
                {(() => {
                  const dl = daysUntilExpiry(myPlan)
                  return dl !== null && dl > 0
                    ? `${t('expiresInLbl')} ${dl} ${t('daysLbl')}`
                    : dl !== null && dl <= 0 ? t('planExpired') : t('validUntil')
                })()}
              </Typography>
            </Paper>
          </Box>

          {/* My sessions list */}
          <Paper sx={{
            p: 1.75, borderRadius: '14px',
            border: `1px solid ${C.border}`,
            background: 'rgba(255,255,255,0.03)',
          }}>
            <Typography sx={{ fontSize: '11px', color: C.muted, fontWeight: 600, mb: 1 }}>
              {t('myTrainings')}
            </Typography>
            {allBooked.length === 0 ? (
              <Typography sx={{ fontSize: '13px', color: C.muted }}>{t('noUpcoming')}</Typography>
            ) : (
              allBooked.map(({ booking, slot }) => (
                <Box key={booking.id} sx={{
                  display: 'flex', alignItems: 'center', gap: 1.5,
                  py: 1, borderBottom: `1px solid ${C.border}`,
                  '&:last-child': { borderBottom: 'none', pb: 0 },
                  '&:first-of-type': { pt: 0 },
                }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: '13px', fontWeight: 700, color: C.text, lineHeight: 1.3 }}>
                      {dayLabel(slot.slot_date, lang)}
                    </Typography>
                    <Typography sx={{ fontSize: '11px', color: C.muted }}>
                      {fmtTime(slot.start_time)} – {fmtTime(slot.end_time)} · {slot.coach_name}
                    </Typography>
                  </Box>
                  {canClientCancel(slot, myPlan).ok && (
                    <Button size="small" disabled={bookingBusy}
                      onClick={() => handleCancelClick(slot)}
                      sx={{
                        minWidth: 'auto', fontSize: '11px', py: '4px', px: 1.25,
                        color: '#F87171', border: '1px solid rgba(248,113,113,0.3)',
                        borderRadius: '8px', flexShrink: 0,
                        '&:hover': { background: 'rgba(248,113,113,0.08)', borderColor: '#F87171' },
                        '&.Mui-disabled': { opacity: 0.5 },
                      }}>
                      {t('cancelBookingBtn')}
                    </Button>
                  )}
                </Box>
              ))
            )}
          </Paper>
        </Box>
      )}

      {/* ── 3-day booking calendar ─────────────────────────────── */}
      {!loaded ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
          <Box sx={{ width: 28, height: 28, borderRadius: '50%', border: `3px solid ${C.primary}`, borderTopColor: 'transparent', animation: 'spin 0.8s linear infinite' }} />
        </Box>
      ) : (
        <>
          {/* Navigation row */}
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
            <Button
              size="small" variant="outlined"
              disabled={dayOffset === 0}
              onClick={() => setDayOffset(p => Math.max(0, p - 3))}
              sx={{
                fontSize: '12px', fontWeight: 700, borderColor: C.border, color: C.muted,
                '&:hover': { borderColor: C.primary, color: C.purple },
                '&.Mui-disabled': { borderColor: C.border, color: C.border },
                minWidth: 0, px: 1.5,
              }}
            >
              ← {lang === 'bg' ? 'Назад' : 'Back'}
            </Button>
            <Typography sx={{ fontSize: '12px', color: C.muted }}>
              {dayDates[0].slice(5).replace('-', '/')} – {dayDates[2].slice(5).replace('-', '/')}
            </Typography>
            <Button
              size="small" variant="outlined"
              onClick={() => setDayOffset(p => p + 3)}
              sx={{
                fontSize: '12px', fontWeight: 700, borderColor: C.border, color: C.muted,
                '&:hover': { borderColor: C.primary, color: C.purple },
                minWidth: 0, px: 1.5,
              }}
            >
              {lang === 'bg' ? 'Напред' : 'Next'} →
            </Button>
          </Box>

          {/* 3 columns */}
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 1.25 }}>
            {dayDates.map(date => {
              const daySlots = (grouped[date] || [])
              const isTdy    = date === today

              return (
                <Box key={date}>
                  {/* Day header */}
                  <Box sx={{
                    px: 1, py: 0.875, mb: 1,
                    borderRadius: '10px',
                    background: isTdy ? C.accentSoft : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${isTdy ? C.primaryA20 : C.border}`,
                    textAlign: 'center',
                  }}>
                    <Typography sx={{ fontSize: '11px', fontWeight: 800, color: isTdy ? C.purple : C.text, textTransform: 'capitalize' }}>
                      {dayLabel(date, lang)}
                    </Typography>
                    <Typography sx={{ fontSize: '10px', color: C.muted }}>
                      {date.slice(5).replace('-', '/')}
                    </Typography>
                  </Box>

                  {/* Slot bubbles */}
                  {daySlots.length === 0 ? (
                    <Box sx={{ textAlign: 'center', py: 2.5 }}>
                      <Typography sx={{ fontSize: '11px', color: C.muted }}>
                        {lang === 'bg' ? 'Няма часове' : 'No slots'}
                      </Typography>
                    </Box>
                  ) : (
                    daySlots.map(slot => {
                      const isBooked    = (myBookings || []).some(b => b.slot_id === slot.id && b.status === 'active')
                      const bookCheck   = !isBooked ? canClientBook(slot, myPlan, myBookings || []) : { ok: false }
                      const cancelCheck = isBooked  ? canClientCancel(slot, myPlan) : { ok: false }
                      const isFull      = (slot.booked_count || 0) >= slot.capacity
                      const freeCount   = slot.capacity - (slot.booked_count || 0)

                      return (
                        <Box key={slot.id} sx={{
                          mb: 1, p: '10px 12px',
                          borderRadius: '12px',
                          border: `1px solid ${isBooked ? C.primaryA20 : C.border}`,
                          background: isBooked
                            ? 'linear-gradient(135deg, rgba(170,169,205,0.12) 0%, rgba(170,169,205,0.06) 100%)'
                            : 'rgba(255,255,255,0.03)',
                          transition: 'border-color 0.15s',
                        }}>
                          {/* Time */}
                          <Typography sx={{ fontWeight: 800, fontSize: '15px', color: C.text, lineHeight: 1.2 }}>
                            {fmtTime(slot.start_time)}
                          </Typography>
                          <Typography sx={{ fontSize: '10px', color: C.muted, mb: 0.625 }}>
                            – {fmtTime(slot.end_time)}
                          </Typography>

                          {/* Coach */}
                          <Typography sx={{ fontSize: '11px', color: C.muted, mb: 0.625, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {slot.coach_name}
                          </Typography>

                          {/* Places badge — same neutral style whether full or
                              not; a full slot isn't an error state, just info. */}
                          <Box sx={{
                            display: 'inline-block', px: 0.75, py: '2px', mb: 1,
                            borderRadius: '6px',
                            background: 'rgba(255,255,255,0.06)',
                            border: `1px solid ${C.border}`,
                          }}>
                            <Typography sx={{ fontSize: '10px', fontWeight: 700, color: C.muted }}>
                              {isFull
                                ? (lang === 'bg' ? 'Запълнен' : 'Full')
                                : (lang === 'bg' ? `${freeCount} св. места` : `${freeCount} free`)}
                            </Typography>
                          </Box>

                          {/* Action */}
                          {isBooked ? (
                            <Box>
                              <Typography sx={{ fontSize: '10px', color: C.text, fontWeight: 700, mb: 0.5 }}>
                                ✓ {t('bookedLabel')}
                              </Typography>
                              {cancelCheck.ok && (
                                // Inverse of the Book button rather than a red
                                // warning: cancelling in good time is a normal,
                                // allowed action, not a destructive one. A late
                                // cancel does cost them, so that one keeps a
                                // warning tint.
                                <Button size="small" fullWidth disabled={bookingBusy}
                                  onClick={() => handleCancelClick(slot)}
                                  sx={{
                                    fontSize: '10px', py: 0.4,
                                    border: `1px solid ${cancelCheck.lateCancel ? 'rgba(248,113,113,0.6)' : C.primary}`,
                                    color: cancelCheck.lateCancel ? '#F87171' : C.primary,
                                    background: 'transparent',
                                    borderRadius: '8px',
                                    fontWeight: 700,
                                    '&:hover': cancelCheck.lateCancel
                                      ? { border: '1px solid #F87171', background: 'rgba(248,113,113,0.08)' }
                                      : { border: `1px solid ${C.primary}`, background: 'rgba(196,233,191,0.12)' },
                                    '&.Mui-disabled': { opacity: 0.5 },
                                  }}>
                                  {t('cancelBookingBtn')}
                                </Button>
                              )}
                            </Box>
                          ) : isFull ? null : bookCheck.ok ? (
                            <Button size="small" fullWidth variant="contained" disabled={bookingBusy}
                              onClick={() => handleBook(slot.id)}
                              sx={{
                                fontSize: '11px', py: 0.5,
                                background: C.primary, color: '#0f1c11', fontWeight: 700,
                                borderRadius: '8px',
                                '&:hover': { background: '#a8e6a3' },
                                '&.Mui-disabled': { opacity: 0.5 },
                              }}>
                              {t('bookBtn')}
                            </Button>
                          ) : bookCheck.locked ? (
                            // Keep a real button — this is the one refusal the
                            // client can actually act on, unlike "past" or "too
                            // late". Tooltip covers desktop hover; the tap
                            // reveals the same text inline for touch, where
                            // hover doesn't exist.
                            <Box>
                              <Tooltip title={bookCheck.reason} enterTouchDelay={0} arrow>
                                <Button size="small" fullWidth variant="contained"
                                  onClick={() => setLockedSlotId(prev => prev === slot.id ? null : slot.id)}
                                  startIcon={<LockOutlinedIcon sx={{ fontSize: '13px !important' }} />}
                                  sx={{
                                    fontSize: '11px', py: 0.5, fontWeight: 700, borderRadius: '8px',
                                    background: 'rgba(248,113,113,0.12)', color: '#F87171',
                                    border: '1px solid rgba(248,113,113,0.35)',
                                    '&:hover': { background: 'rgba(248,113,113,0.2)' },
                                  }}>
                                  {t('bookBtn')}
                                </Button>
                              </Tooltip>
                              {lockedSlotId === slot.id && (
                                <Typography sx={{ fontSize: '10px', color: '#F87171', lineHeight: 1.35, mt: 0.5 }}>
                                  {bookCheck.reason}
                                </Typography>
                              )}
                            </Box>
                          ) : (
                            <Typography sx={{ fontSize: '10px', color: C.muted, fontStyle: 'italic', lineHeight: 1.3 }}>
                              {bookCheck.reason}
                            </Typography>
                          )}
                        </Box>
                      )
                    })
                  )}
                </Box>
              )
            })}
          </Box>
        </>
      )}

      {/* Free-pass confirmation dialog */}
      <Dialog open={!!confirmSlot} onClose={() => setConfirmSlot(null)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { background: '#1e1e2e', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px' } }}>
        <DialogTitle sx={{ fontWeight: 800, fontSize: '15px' }}>
          {lang === 'bg' ? 'Безплатна отмяна' : 'Free cancellation'}
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '13px', color: 'rgba(255,255,255,0.7)', lineHeight: 1.6 }}>
            {lang === 'bg'
              ? 'Часът е по-малко от 24ч. Ще използваш безплатната си отмяна за този абонамент. Следваща отмяна в последния момент ще изгори кредит.'
              : 'This session is less than 24h away. You will use your free late cancellation for this subscription. Next last-minute cancel will consume a credit.'}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, gap: 1 }}>
          <Button onClick={() => setConfirmSlot(null)} sx={{ color: 'rgba(255,255,255,0.5)' }}>
            {lang === 'bg' ? 'Назад' : 'Back'}
          </Button>
          <Button variant="contained" onClick={handleConfirmFreePass}
            sx={{ background: '#F87171', color: '#fff', fontWeight: 700, '&:hover': { background: '#ef4444' } }}>
            {lang === 'bg' ? 'Отмени часа' : 'Cancel session'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
