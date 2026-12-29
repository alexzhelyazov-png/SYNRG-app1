import { useEffect, useState, useMemo } from 'react'
import {
  Box, Typography, Paper, Button, Chip, Divider, IconButton, Tooltip,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField,
  MenuItem, Select, FormControl, InputLabel, ListSubheader, CircularProgress,
  Tab, Tabs, Alert, Collapse, useMediaQuery,
  Checkbox, FormControlLabel,
  RadioGroup, Radio, FormLabel, LinearProgress,
} from '@mui/material'
import { useTheme }          from '@mui/material/styles'
import CalendarMonthIcon     from '@mui/icons-material/CalendarMonth'
import AccessTimeIcon        from '@mui/icons-material/AccessTime'
import AddIcon               from '@mui/icons-material/Add'
import EditIcon              from '@mui/icons-material/Edit'
import DeleteOutlineIcon     from '@mui/icons-material/DeleteOutline'
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined'
import UnarchiveOutlinedIcon from '@mui/icons-material/UnarchiveOutlined'
import PersonAddIcon         from '@mui/icons-material/PersonAdd'
import PersonRemoveIcon      from '@mui/icons-material/PersonRemove'
import CreditCardIcon        from '@mui/icons-material/CreditCard'
import PeopleIcon            from '@mui/icons-material/People'
import WarningAmberIcon      from '@mui/icons-material/WarningAmber'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import FitnessCenterIcon     from '@mui/icons-material/FitnessCenter'
import ExpandMoreIcon        from '@mui/icons-material/ExpandMore'
import ExpandLessIcon        from '@mui/icons-material/ExpandLess'
import ChevronLeftIcon       from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon      from '@mui/icons-material/ChevronRight'
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings'
import EmailIcon               from '@mui/icons-material/Email'
import LocalFireDepartmentIcon from '@mui/icons-material/LocalFireDepartment'
import LockOutlinedIcon        from '@mui/icons-material/LockOutlined'
import Switch                from '@mui/material/Switch'
import { useApp }            from '../context/AppContext'
import SiteTab               from './AdminSiteTab'
import ProgramsTab           from './AdminProgramsTab'
import SubscriptionsTab      from './AdminSubscriptionsTab'
import AdminMessagesTab      from './AdminMessagesTab'
import AdminAttentionTab     from './AdminAttentionTab'
import { useBooking }        from '../context/BookingContext'
import { C }                 from '../theme'
import { NutritionPlanBuilderDialog } from './AdminNutritionPlan'
import { DB }                from '../lib/db'
import { MODULE_DEFS, MODULE_PRESETS, ADMIN_MANAGEABLE_MODULES, REMOTE_MODULES, FREE_MODULES } from '../lib/modules'
import {
  isoToday, isoDatePlusDays, groupByDate, dayLabel, fmtTime,
  occupancyStr, planLabel, fmtValidTo, isPlanActive, creditsRemaining,
  daysUntilExpiry, effectiveValidTo, isFullAdmin,
  PLAN_CONFIGS, LEGACY_PLAN_TYPES, NEW_PLAN_TYPES, DEFAULT_PRICES,
} from '../lib/bookingUtils'
import { bookingLabel } from '../lib/guestBooking'
import { parseDate } from '../lib/utils'

const WEEKDAY_KEYS = [1, 2, 3, 4, 5, 6, 0] // Mon–Sun display order

// ── Branded email HTML builder ────────────────────────────────
function buildBroadcastHtml(text) {
  const escaped = (text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')
  return `<div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px;background:#111;color:#e0e0e0;border-radius:16px">
    <h2 style="color:#c4e9bf;margin:0 0 16px;font-size:20px;font-weight:800">SYNRG Beyond Fitness</h2>
    <div style="font-size:15px;line-height:1.7;color:#ccc">${escaped}</div>
    <p style="margin-top:32px;font-size:12px;color:#555">synrg-beyondfitness.com</p>
  </div>`
}

// ── Stat Card (dashboard) ────────────────────────────────────
function StatCard({ icon: Icon, label, value, color, onClick }) {
  return (
    <Paper onClick={onClick} sx={{
      p: 2, borderRadius: '16px', flex: 1, minWidth: 120,
      border: `1px solid ${color}22`,
      background: `${color}08`,
      cursor: onClick ? 'pointer' : 'default',
      transition: 'transform 0.15s',
      '&:hover': onClick ? { transform: 'translateY(-2px)' } : {},
    }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
        <Icon sx={{ fontSize: 18, color }} />
        <Typography sx={{ fontSize: '11px', color: C.muted, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          {label}
        </Typography>
      </Box>
      <Typography sx={{ fontWeight: 800, fontSize: '26px', color }}>
        {value}
      </Typography>
    </Paper>
  )
}

// ── Create/edit slot dialog ──────────────────────────────────
function SlotDialog({ open, onClose, onSave, coaches, t }) {
  const today = isoToday()
  const [mode,       setMode]       = useState('single') // 'single' | 'recurring'
  const [slotDate,   setSlotDate]   = useState(today)
  const [startTime,  setStartTime]  = useState('09:00')
  const [endTime,    setEndTime]    = useState('10:00')
  const [coachName,  setCoachName]  = useState(coaches[0]?.name || '')
  const [capacity,   setCapacity]   = useState(3)
  const [notes,      setNotes]      = useState('')
  const [startDate,  setStartDate]  = useState(today)
  const [endDate,    setEndDate]    = useState(isoDatePlusDays(13))
  const [weekdays,   setWeekdays]   = useState([1, 2, 3, 4, 5]) // Mon–Fri
  const [saving,     setSaving]     = useState(false)
  const [result,     setResult]     = useState(null) // { created: N }

  const WEEKDAY_LABELS_BG = { 0:'Нед',1:'Пон',2:'Вт',3:'Ср',4:'Чет',5:'Пет',6:'Съб' }

  function toggleWeekday(d) {
    setWeekdays(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d])
  }

  async function handleSave() {
    setSaving(true); setResult(null)
    const coach = coaches.find(c => c.name === coachName)
    if (mode === 'single') {
      const res = await onSave({ mode: 'single', slot_date: slotDate, start_time: startTime, end_time: endTime,
        coach_id: coach?.id || null, coach_name: coachName, capacity: Number(capacity), notes })
      setSaving(false)
      if (!res?.error) { onClose(); resetForm() }
    } else {
      const res = await onSave({ mode: 'recurring', startDate, endDate, weekdays,
        startTime, endTime, coachId: coach?.id || null, coachName, capacity: Number(capacity), notes })
      setSaving(false)
      if (res?.created !== undefined) setResult(res)
    }
  }

  function resetForm() {
    setSlotDate(today); setStartTime('09:00'); setEndTime('10:00')
    setCapacity(3); setNotes(''); setResult(null)
  }

  const inputSx = {
    '& .MuiInputBase-input':           { color: C.text },
    '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border },
    '& .MuiInputLabel-root':            { color: C.muted },
    '& .MuiInputBase-input::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' },
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
      <DialogTitle sx={{ fontWeight: 700, color: C.text }}>{t('createSlotTitle')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important' }}>

        {/* Mode tabs */}
        <Box sx={{ display: 'flex', gap: 1, mb: 0.5 }}>
          {['single', 'recurring'].map(m => (
            <Box key={m} onClick={() => setMode(m)} sx={{
              px: 2, py: 0.75, borderRadius: '100px', cursor: 'pointer', fontSize: '13px', fontWeight: 700,
              background: mode === m ? C.primary : 'transparent',
              color:      mode === m ? C.primaryOn : C.text,
              border:     `1px solid ${mode === m ? C.primary : C.loganBorder}`,
              transition: 'all 0.22s',
              '&:hover': mode === m ? {} : { borderColor: C.logan, background: C.loganDeep },
            }}>
              {m === 'single' ? t('createOne') : t('createMulti')}
            </Box>
          ))}
        </Box>

        {/* Coach */}
        <FormControl fullWidth size="small">
          <InputLabel sx={{ color: C.muted }}>{t('slotCoachLbl')}</InputLabel>
          <Select value={coachName} onChange={e => setCoachName(e.target.value)} label={t('slotCoachLbl')}
            sx={{ color: C.text, '.MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}>
            {coaches.map(c => <MenuItem key={c.name} value={c.name}>{c.name}</MenuItem>)}
          </Select>
        </FormControl>

        {/* Time */}
        <Box sx={{ display: 'flex', gap: 1.5 }}>
          <TextField label={t('slotStartLbl')} type="time" size="small" fullWidth
            value={startTime} onChange={e => setStartTime(e.target.value)} sx={inputSx}
            InputLabelProps={{ shrink: true }} />
          <TextField label={t('slotEndLbl')} type="time" size="small" fullWidth
            value={endTime} onChange={e => setEndTime(e.target.value)} sx={inputSx}
            InputLabelProps={{ shrink: true }} />
        </Box>

        {/* Capacity */}
        <TextField label={t('slotCapacityLbl')} type="number" size="small"
          value={capacity} onChange={e => setCapacity(e.target.value)}
          inputProps={{ min: 1, max: 30 }} sx={inputSx} />

        {/* Single: date */}
        {mode === 'single' && (
          <TextField label={t('slotDateLbl')} type="date" size="small"
            value={slotDate} onChange={e => setSlotDate(e.target.value)}
            sx={inputSx} InputLabelProps={{ shrink: true }} />
        )}

        {/* Recurring: date range + weekdays */}
        {mode === 'recurring' && (
          <>
            <Box sx={{ display: 'flex', gap: 1.5 }}>
              <TextField label={t('dateFrom')} type="date" size="small" fullWidth
                value={startDate} onChange={e => setStartDate(e.target.value)}
                sx={inputSx} InputLabelProps={{ shrink: true }} />
              <TextField label={t('dateTo')} type="date" size="small" fullWidth
                value={endDate} onChange={e => setEndDate(e.target.value)}
                sx={inputSx} InputLabelProps={{ shrink: true }} />
            </Box>
            <Box>
              <Typography sx={{ fontSize: '12px', color: C.muted, mb: 0.75 }}>
                {t('selectWeekdays')}
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                {WEEKDAY_KEYS.map(d => (
                  <Box key={d} onClick={() => toggleWeekday(d)} sx={{
                    px: 1.5, py: 0.5, borderRadius: '8px', cursor: 'pointer',
                    fontSize: '12px', fontWeight: 700,
                    background: weekdays.includes(d) ? C.primaryContainer : 'rgba(255,255,255,0.06)',
                    color:      weekdays.includes(d) ? C.purple : C.muted,
                    border:     `1px solid ${weekdays.includes(d) ? C.primaryA20 : C.border}`,
                  }}>
                    {WEEKDAY_LABELS_BG[d]}
                  </Box>
                ))}
              </Box>
            </Box>
          </>
        )}

        {/* Notes */}
        <TextField label={t('slotNotesLbl')} size="small" multiline rows={2}
          value={notes} onChange={e => setNotes(e.target.value)} sx={inputSx} />

        {/* Result */}
        {result && (
          <Alert severity="success" sx={{ borderRadius: '10px' }}>
            {t('slotsCreatedMsg')}: {result.created}
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={() => { onClose(); resetForm() }} sx={{ color: C.muted }}>
          {t('cancelBtn')}
        </Button>
        <Button variant="contained" onClick={handleSave} disabled={saving}
          sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
          {saving ? <CircularProgress size={16} /> : (mode === 'single' ? t('createSlotBtn') : t('createRecurring'))}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// ── Activate/manage plan dialog ──────────────────────────────
function PlanDialog({ open, onClose, onActivate, onExtend, onAdjust, onMarkPaid, onRefund, client, plan, t }) {
  // No mode selected by default when a plan already exists — the dialog opens
  // on the paid/unpaid status alone, not a pre-filled "create new plan" form
  // sitting redundantly underneath it. A brand-new client (no plan yet) has
  // only one thing to do here, so that one skips straight to the form.
  const [mode,          setMode]         = useState(plan ? null : 'activate') // null | 'activate' | 'extend' | 'adjust' | 'refund'
  const [planType,      setPlanType]     = useState('')
  const [validFrom,     setValidFrom]    = useState(isoToday())
  const [validTo,       setValidTo]      = useState(() => isoDatePlusDays(30))
  const [extendTo,      setExtendTo]     = useState('')
  const [credUsed,      setCredUsed]     = useState(plan?.credits_used ?? 0)
  const [refundAmount,  setRefundAmount] = useState(plan?.price ?? 0)
  const [refundReason,  setRefundReason] = useState('')
  const [startCredits,  setStartCredits] = useState('')
  const [saving,        setSaving]       = useState(false)
  const [marking,       setMarking]      = useState(false)

  // When planType changes, reset startCredits.
  useEffect(() => {
    setStartCredits('')
  }, [planType])

  // When validFrom changes, update validTo to 30 days later
  useEffect(() => {
    const d = new Date(validFrom + 'T00:00:00'); d.setDate(d.getDate() + 30)
    setValidTo(d.toISOString().slice(0, 10))
  }, [validFrom])

  useEffect(() => {
    if (plan) {
      const eff = effectiveValidTo(plan)
      setExtendTo(eff || isoDatePlusDays(7))
      setCredUsed(plan.credits_used || 0)
    }
  }, [plan])

  async function handleMarkPaid() {
    if (!plan || marking || !onMarkPaid) return
    setMarking(true)
    await onMarkPaid(plan)
    setMarking(false)
  }

  async function handleSave() {
    setSaving(true)
    let res
    if (mode === 'activate' && planType) {
      // Activating a plan only ever grants access — it never carries a
      // price or a paid flag. Those get set exactly once, together, the
      // moment a real payment is recorded (see markPaidShared). That's what
      // makes it structurally impossible for one cash handover to end up
      // priced on two separate rows.
      const sc = startCredits !== '' ? Number(startCredits) : null
      res = await onActivate(client.id, planType, validFrom, sc, validTo)
    } else if (mode === 'extend') {
      res = await onExtend(plan.id, extendTo)
    } else if (mode === 'adjust') {
      res = await onAdjust(plan.id, Number(credUsed))
    } else if (mode === 'refund') {
      res = await onRefund(plan.id, Number(refundAmount), refundReason)
    }
    setSaving(false)
    if (!res?.error) onClose()
  }

  const inputSx = {
    '& .MuiInputBase-input':           { color: C.text },
    '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border },
    '& .MuiInputLabel-root':            { color: C.muted },
    '& .MuiInputBase-input::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' },
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
      <DialogTitle sx={{ fontWeight: 700, color: C.text }}>
        {t('planFor')}: {client?.name}
      </DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important' }}>

        {/* Current plan + paid status — the primary thing this dialog is for */}
        {plan ? (
          <Box sx={{
            p: 1.5, borderRadius: '10px', background: 'rgba(255,255,255,0.04)',
            border: `1px solid ${C.border}`,
          }}>
            <Typography sx={{ fontSize: '12px', color: C.muted, mb: 1 }}>
              {t('hasActivePlan')}: {planLabel(plan.plan_type, t)}
              {plan.plan_type !== 'unlimited' && ` · ${creditsRemaining(plan)}/${plan.credits_total}`}
              {' · '}{t('validUntil')}: {fmtValidTo(plan)}
            </Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.25, borderRadius: '100px',
                background: plan.is_paid ? 'rgba(74,222,128,0.1)' : 'rgba(248,113,113,0.1)',
                border: `1px solid ${plan.is_paid ? 'rgba(74,222,128,0.25)' : 'rgba(248,113,113,0.25)'}` }}>
                <Box sx={{ width: 6, height: 6, borderRadius: '50%', background: plan.is_paid ? C.primary : '#F87171' }} />
                <Typography sx={{ fontSize: '11px', fontWeight: 700, color: plan.is_paid ? C.primary : '#F87171' }}>
                  {plan.is_paid ? t('paidLbl') : t('unpaidLbl')}
                </Typography>
              </Box>
              {!plan.is_paid && onMarkPaid && (
                <Button size="small" onClick={handleMarkPaid} disabled={marking}
                  sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700, fontSize: '12px',
                    px: 1.5, py: 0.4, borderRadius: '8px', textTransform: 'none',
                    '&:hover': { background: C.primaryHover } }}>
                  {marking ? '…' : (t('markPaidBtn') || 'Отбележи платено')}
                </Button>
              )}
            </Box>
          </Box>
        ) : (
          <Typography sx={{ fontSize: '12px', color: '#F87171', fontWeight: 700 }}>{t('hasNoPlan')}</Typography>
        )}

        {/* Mode buttons */}
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {[
            { key: 'activate', label: t('activatePlanBtn') },
            ...(plan ? [{ key: 'extend', label: t('extendPlanBtn') }] : []),
            ...(plan && plan.plan_type !== 'unlimited' ? [{ key: 'adjust', label: t('adjustCreditsBtn') }] : []),
            ...(plan && plan.is_paid ? [{ key: 'refund', label: t('refundPlanBtn') || 'Възстанови сума' }] : []),
          ].map(({ key, label }) => (
            <Box key={key} onClick={() => setMode(key)} sx={{
              px: 2, py: 0.75, borderRadius: '100px', cursor: 'pointer', fontSize: '12px', fontWeight: 700,
              background: mode === key ? C.primary : 'transparent',
              color:      mode === key ? C.primaryOn : C.text,
              border:     `1px solid ${mode === key ? C.primary : C.loganBorder}`,
              transition: 'all 0.22s',
              '&:hover': mode === key ? {} : { borderColor: C.logan, background: C.loganDeep },
            }}>
              {label}
            </Box>
          ))}
        </Box>

        {/* Activate mode — full create form, only when explicitly chosen (or
            there's nothing else to show because there's no plan yet) */}
        {mode === 'activate' && (
          <>
            {/* Activating only ever grants access for a period — it never
                carries a price or paid status (see handleSave). So there's
                nothing left here to warn about double-charging or
                mismatched tariffs: a plan can't become revenue until it's
                explicitly marked paid, exactly once, via "Отбележи платено"
                above — which is the only place an amount ever gets typed. */}
            <FormControl fullWidth size="small">
              <InputLabel sx={{ color: C.muted }}>{t('selectPlanType')}</InputLabel>
              <Select value={planType} onChange={e => setPlanType(e.target.value)} label={t('selectPlanType')}
                displayEmpty
                sx={{ color: planType ? C.text : C.muted, '.MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}>
                <MenuItem value="" disabled><em>{t('selectPlanType')}</em></MenuItem>
                <ListSubheader sx={{ color: C.purple, fontWeight: 700, lineHeight: '28px' }}>{t('newPackagesGroup') || 'Нови пакети'}</ListSubheader>
                {NEW_PLAN_TYPES.map(pt => <MenuItem key={pt} value={pt}>{planLabel(pt, t)}</MenuItem>)}
                <ListSubheader sx={{ color: C.muted, fontWeight: 700, lineHeight: '28px' }}>{t('legacyPackagesGroup') || 'Стари пакети – само активни клиенти'}</ListSubheader>
                {LEGACY_PLAN_TYPES.map(pt => <MenuItem key={pt} value={pt}>{planLabel(pt, t)}</MenuItem>)}
              </Select>
            </FormControl>
            <TextField label={t('validFromLbl')} type="date" size="small"
              value={validFrom} onChange={e => setValidFrom(e.target.value)}
              sx={inputSx} InputLabelProps={{ shrink: true }} />
            {/* Migration override: remaining sessions from old platform */}
            {planType && planType !== 'unlimited' && (() => {
              const total = PLAN_CONFIGS[planType]?.credits ?? 12
              const remaining = startCredits !== '' ? Number(startCredits) : total
              return (
                <Box sx={{ p: 1.5, borderRadius: '12px', background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}` }}>
                  <Typography sx={{ fontSize: '11px', color: C.muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.7px', mb: 1 }}>
                    {t('migrationLbl')}
                  </Typography>
                  <TextField label={t('startingCreditsLbl')} type="number" size="small" fullWidth
                    value={startCredits}
                    onChange={e => setStartCredits(e.target.value)}
                    placeholder={String(total)}
                    inputProps={{ min: 0, max: total }}
                    sx={inputSx}
                    helperText={startCredits === ''
                      ? t('startingCreditsHint')
                      : `${t('creditsLeft')}: ${remaining} / ${total}`}
                    FormHelperTextProps={{ sx: { color: startCredits !== '' ? C.purple : C.muted } }}
                  />
                </Box>
              )
            })()}

            <TextField label={t('validUntil')} type="date" size="small"
              value={validTo} onChange={e => setValidTo(e.target.value)}
              sx={inputSx} InputLabelProps={{ shrink: true }} />

            {/* Module access — reviewed at plan setup, not on every extend/adjust */}
            {client && (
              <Box sx={{ p: 1.5, borderRadius: '10px', background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}` }}>
                <Typography sx={{ fontSize: '11px', color: C.muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.7px', mb: 1 }}>
                  {t('editModules')}
                </Typography>
                <ClientModuleEditor clientId={client.id} currentModules={client.modules} t={t} lang="bg" />
              </Box>
            )}
          </>
        )}

        {/* Extend mode — just the date, nothing else */}
        {mode === 'extend' && plan && (
          <TextField label={t('extendTo')} type="date" size="small"
            value={extendTo} onChange={e => setExtendTo(e.target.value)}
            sx={inputSx} InputLabelProps={{ shrink: true }} />
        )}

        {/* Adjust credits */}
        {mode === 'adjust' && plan && plan.plan_type !== 'unlimited' && (
          <>
            <TextField label={t('newCreditsUsed')} type="number" size="small"
              value={credUsed} onChange={e => setCredUsed(e.target.value)}
              inputProps={{ min: 0, max: plan.credits_total || 99 }}
              sx={inputSx} />
            <Typography sx={{ fontSize: '12px', color: C.muted }}>
              {t('creditsLeft')}: {Math.max(0, plan.credits_total - Number(credUsed))}
            </Typography>
          </>
        )}

        {/* Refund — ends the plan WITHOUT deleting it, so Finance keeps an
            accurate record of what cash actually stayed (price - refund). */}
        {mode === 'refund' && plan && (
          <>
            <Typography sx={{ fontSize: '12px', color: C.muted }}>
              {t('refundHintLbl')} {plan.price} €. {t('refundHintLbl2')}
            </Typography>
            <TextField label={t('refundAmountLbl') || 'Върната сума (€)'} type="number" size="small"
              value={refundAmount} onChange={e => setRefundAmount(e.target.value)}
              inputProps={{ min: 0, max: plan.price, step: 1 }}
              sx={inputSx} />
            <TextField label={t('refundReasonLbl') || 'Причина (по избор)'} size="small"
              value={refundReason} onChange={e => setRefundReason(e.target.value)}
              sx={inputSx} />
            <Typography sx={{ fontSize: '12px', color: C.primary, fontWeight: 700 }}>
              {t('refundNetLbl') || 'Остава като приход'}: {Math.max(0, Number(plan.price) - (Number(refundAmount) || 0))} €
            </Typography>
          </>
        )}

      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ color: C.muted }}>{t('cancelBtn')}</Button>
        {mode && (
          <Button variant="contained" onClick={handleSave}
            disabled={saving || (mode === 'activate' && !planType) || (mode === 'refund' && Number(refundAmount) <= 0)}
            sx={{ background: mode === 'refund' ? '#F87171' : C.primary, color: mode === 'refund' ? '#fff' : '#0f1c11', fontWeight: 700 }}>
            {saving ? <CircularProgress size={16} /> : (mode === 'refund' ? (t('refundBtn') || 'Възстанови сума') : t('saveBtn'))}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}

// One tap from wherever a full admin is looking at a client — this dialog,
// the Клиенти coach screen, or the plan-edit checkbox all end up here so the
// three don't drift (same fields, same notification). Callers already gate
// entry to full admins (Admin.jsx is route-gated; the coach-screen button
// checks isFullAdmin directly), so this trusts its caller rather than
// re-checking auth.
async function markPlanPaidShared(plan, client, auth, loadAllPlans, showSnackbar, t) {
  if (!plan) return
  try {
    // Same guard as the Абонаменти quick-toggle: catch marking a SECOND plan
    // paid for this client within a short window (the exact pattern that
    // double-counted one real payment as two in production).
    const siblings = await DB.findWhere('client_plans', 'client_id', plan.client_id).catch(() => [])
    const recentOther = siblings.find(p =>
      p.id !== plan.id && p.is_paid && p.paid_at &&
      (Date.now() - new Date(p.paid_at).getTime()) < 24 * 60 * 60 * 1000
    )
    if (recentOther && !window.confirm(
      `${client?.name || 'Клиентът'} вече има друг план, маркиран платен през последните 24ч. Да маркирам и този като платен?`
    )) return
    // The amount is asked for HERE, not at plan creation — a plan never
    // carries a price until the moment it's actually paid, so there's
    // nothing left lying around to double-count on a later renewal.
    // Pre-filled with the standard tariff; editable for real discounts.
    const suggested = DEFAULT_PRICES[plan.plan_type] ?? plan.price ?? 0
    const input = window.prompt(
      t('askAmountPaid') || 'Платена сума (€):',
      String(suggested)
    )
    if (input === null) return
    const amount = Number(input)
    if (!Number.isFinite(amount) || amount < 0) {
      showSnackbar(t('invalidAmountMsg') || 'Невалидна сума', 'error')
      return
    }
    await DB.update('client_plans', plan.id, {
      is_paid: true,
      paid_at: new Date().toISOString(),
      paid_by: auth.name,
      price: amount,
    })
    await DB.insertNotification(
      auth.name, client.name, 'payment',
      `${auth.name} отбеляза ${client.name} като платил ${amount} €`
    )
    await loadAllPlans()
    showSnackbar(t('markedPaidMsg') || 'Отбелязано като платено')
  } catch {
    showSnackbar(t('errServer') || 'Грешка — опитай пак', 'error')
  }
}

// ── Client Info Dialog (popup) ─────────────────────────────────
function ClientInfoDialog({ open, onClose, client, plan, allClientPlans, workouts, t, onMarkPaid }) {
  const history = (allClientPlans || []).filter(p => p.id !== plan?.id)
  const [upcomingBookings, setUpcomingBookings] = useState([])
  const [pastBookings,    setPastBookings]    = useState([])
  const [bookingsLoading, setBookingsLoading] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const [nutriOpen, setNutriOpen] = useState(false)

  useEffect(() => {
    if (open && client?.id) {
      setBookingsLoading(true)
      Promise.all([
        DB.getClientUpcomingBookings(client.id),
        DB.getClientPastBookings(client.id),
      ]).then(([upcoming, past]) => {
        setUpcomingBookings((upcoming || []).filter(b => b.slots))
        setPastBookings(past || [])
        setBookingsLoading(false)
      })
    } else {
      setUpcomingBookings([])
      setPastBookings([])
    }
  }, [open, client?.id, reloadTick])

  const infoRow = (label, value, color) => (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5 }}>
      <Typography sx={{ fontSize: '12px', color: C.muted, fontWeight: 600 }}>{label}</Typography>
      <Typography sx={{ fontSize: '12px', color: color || C.text, fontWeight: 700 }}>{value}</Typography>
    </Box>
  )

  if (!client) return null
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}`, maxHeight: '85vh' } }}>
      <DialogTitle sx={{ fontWeight: 800, color: C.text, pb: 0.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Box sx={{
          width: 38, height: 38, borderRadius: '50%', flexShrink: 0,
          background: plan ? C.primaryContainer : 'rgba(248,113,113,0.15)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '15px', fontWeight: 800, color: plan ? C.purple : '#F87171',
        }}>
          {client.name.charAt(0).toUpperCase()}
        </Box>
        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: '16px' }}>{client.name}</Typography>
          {client.email && <Typography sx={{ fontSize: '11px', color: C.muted }}>{client.email}</Typography>}
        </Box>
      </DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>

        {/* ── Current plan ── */}
        <Box sx={{ p: 1.5, borderRadius: '14px', background: 'rgba(255,255,255,0.03)', border: `1px solid ${C.border}` }}>
          <Typography sx={{ fontSize: '10px', fontWeight: 800, color: C.purple, textTransform: 'uppercase', letterSpacing: '0.7px', mb: 1 }}>
            {t('planDetailsLbl')}
          </Typography>
          {plan ? (
            <>
              {infoRow(t('planTypeLbl'), `${planLabel(plan.plan_type, t)}${plan.plan_type !== 'unlimited' ? ` · ${creditsRemaining(plan)}/${plan.credits_total}` : ''}`)}
              {infoRow(t('validFromLbl'), `${plan.valid_from || '—'} — ${plan.extended_to || plan.valid_to || '—'}`)}
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 0.5 }}>
                <Typography sx={{ fontSize: '12px', color: C.muted, fontWeight: 600 }}>{t('priceLbl')}</Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography sx={{ fontSize: '12px', color: C.text, fontWeight: 700 }}>{plan.price ? `${plan.price} EUR` : t('freeLbl')}</Typography>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.25, borderRadius: '100px',
                    background: plan.is_paid ? 'rgba(74,222,128,0.1)' : 'rgba(248,113,113,0.1)',
                    border: `1px solid ${plan.is_paid ? 'rgba(74,222,128,0.25)' : 'rgba(248,113,113,0.25)'}` }}>
                    <Box sx={{ width: 6, height: 6, borderRadius: '50%', background: plan.is_paid ? C.primary : '#F87171' }} />
                    <Typography sx={{ fontSize: '10px', fontWeight: 700, color: plan.is_paid ? C.primary : '#F87171' }}>
                      {plan.is_paid ? t('paidLbl') : t('unpaidLbl')}
                    </Typography>
                  </Box>
                </Box>
              </Box>
              {!plan.is_paid && onMarkPaid && (
                <Button
                  size="small"
                  fullWidth
                  onClick={() => onMarkPaid(plan, client)}
                  sx={{
                    mt: 1, background: C.primary, color: '#0f1c11', fontWeight: 700, fontSize: '12.5px',
                    py: 0.6, borderRadius: '8px', textTransform: 'none',
                    '&:hover': { background: C.primaryHover },
                  }}
                >
                  {t('markPaidBtn') || 'Отбележи платено'}
                </Button>
              )}
            </>
          ) : (
            <Typography sx={{ fontSize: '12px', color: '#F87171', fontWeight: 700 }}>{t('hasNoPlan')}</Typography>
          )}
        </Box>

        {/* ── Workouts & booked sessions — always shown ── */}
        {(() => {
          const toIso = d => { if (!d) return ''; if (d[4] === '-') return d; const p = d.split('.'); return p.length === 3 ? `${p[2]}-${p[1]}-${p[0]}` : d }
          const todayIso = new Date().toISOString().slice(0, 10)
          const upcoming = workouts.filter(w => toIso(w.date) > todayIso)
          const past = workouts.filter(w => toIso(w.date) <= todayIso)
          return (
            <Box sx={{ p: 1.5, borderRadius: '14px', background: 'rgba(255,255,255,0.03)', border: `1px solid ${C.border}` }}>
              <Typography sx={{ fontSize: '10px', fontWeight: 800, color: C.primary, textTransform: 'uppercase', letterSpacing: '0.7px', mb: 0.75 }}>
                {t('bookedSessionsLbl')} / {t('upcomingWorkoutsLbl')}
              </Typography>
              {upcomingBookings.length > 0 ? (
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mb: (upcoming.length || past.length) ? 1 : 0 }}>
                  {upcomingBookings.map((b, i) => (
                    <Chip key={b.id || i}
                      label={`${b.slots.date} ${b.slots.start_time?.slice(0,5) || ''}${b.slots.coach_name ? ' · ' + b.slots.coach_name : ''}`}
                      size="small"
                      sx={{ fontSize: '11px', fontWeight: 600, height: 24, background: 'rgba(74,222,128,0.1)', color: C.primary, border: `1px solid rgba(74,222,128,0.2)` }} />
                  ))}
                </Box>
              ) : (
                !upcoming.length && <Typography sx={{ fontSize: '11px', color: C.muted, mb: past.length ? 1 : 0 }}>{t('noUpcomingSessions') || 'Няма предстоящи'}</Typography>
              )}
              {upcoming.length > 0 && (
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mb: past.length ? 1 : 0 }}>
                  {upcoming.map((w, i) => (
                    <Chip key={w.id || i} label={`${w.date}${w.category ? ' · ' + t(w.category) : ''}`} size="small"
                      sx={{ fontSize: '11px', fontWeight: 600, height: 24, background: 'rgba(170,169,205,0.1)', color: C.purple, border: `1px solid rgba(170,169,205,0.2)` }} />
                  ))}
                </Box>
              )}

              <Typography sx={{ fontSize: '10px', fontWeight: 800, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.7px', mb: 0.75, mt: 1 }}>
                {t('workoutHistory')} ({pastBookings.length})
              </Typography>
              {bookingsLoading ? (
                <Typography sx={{ fontSize: '11px', color: C.muted }}>{t('loading') || 'Зарежда се...'}</Typography>
              ) : pastBookings.length > 0 ? (
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                  {pastBookings.slice(0, 30).map((b, i) => (
                    <Chip key={b.id || i}
                      label={`${b.slots.date}${b.slots.coach_name ? ' · ' + b.slots.coach_name : ''}`}
                      size="small"
                      sx={{ fontSize: '10px', fontWeight: 600, height: 22, background: 'rgba(255,255,255,0.06)', color: C.muted }} />
                  ))}
                  {pastBookings.length > 30 && (
                    <Chip label={`+${pastBookings.length - 30}`} size="small"
                      sx={{ fontSize: '10px', fontWeight: 600, height: 22, background: 'rgba(255,255,255,0.04)', color: C.muted }} />
                  )}
                </Box>
              ) : (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography sx={{ fontSize: '11px', color: C.muted }}>{t('noWorkoutsYet') || 'Няма записани тренировки'}</Typography>
                  <Typography
                    onClick={() => setReloadTick(n => n + 1)}
                    sx={{ fontSize: '11px', color: C.primary, cursor: 'pointer', fontWeight: 700, textDecoration: 'underline' }}>
                    {t('retry') || 'Презареди'}
                  </Typography>
                </Box>
              )}
            </Box>
          )
        })()}

        {/* ── Plan history (compact) — always shown ── */}
        <Box sx={{ p: 1.5, borderRadius: '14px', background: 'rgba(255,255,255,0.03)', border: `1px solid ${C.border}` }}>
          <Typography sx={{ fontSize: '10px', fontWeight: 800, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.7px', mb: 0.75 }}>
            {t('planHistoryLbl')}
          </Typography>
          {history.length > 0 ? (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              {history.map((h, i) => (
                <Box key={h.id || i} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box sx={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: h.is_paid ? 'rgba(74,222,128,0.6)' : 'rgba(248,113,113,0.6)' }} />
                  <Typography sx={{ fontSize: '12px', color: C.text, fontWeight: 600 }}>
                    {planLabel(h.plan_type, t)} {h.valid_from || '?'} — {h.extended_to || h.valid_to || '?'}
                  </Typography>
                  {h.price > 0 && <Typography sx={{ fontSize: '11px', color: C.muted, ml: 'auto' }}>{h.price} EUR</Typography>}
                </Box>
              ))}
            </Box>
          ) : (
            <Typography sx={{ fontSize: '11px', color: C.muted }}>{t('noPlanHistory')}</Typography>
          )}
        </Box>

      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, gap: 1 }}>
        <Button onClick={() => setNutriOpen(true)}
          sx={{ color: C.primary, border: `1px solid ${C.primaryA20}`, borderRadius: '100px',
            px: 2, fontWeight: 700, fontSize: '13px', textTransform: 'none' }}>
          Хранителен план
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose} sx={{ color: C.muted }}>{t('cancelBtn') || 'Затвори'}</Button>
      </DialogActions>
      <NutritionPlanBuilderDialog open={nutriOpen} onClose={() => setNutriOpen(false)} client={client} />
    </Dialog>
  )
}

// ── Client Plan Row (compact) ─────────────────────────────────
function ClientPlanRow({ client, plan, onOpen, onManage, onDelete, onArchive, onUnarchive, onQuickExtend, t, lang }) {
  const active   = isPlanActive(plan)
  const credits  = plan ? creditsRemaining(plan) : null
  const isLow    = plan && plan.plan_type !== 'unlimited' && credits !== null && credits <= 2
  const isPaid   = plan?.is_paid
  // Any expired plan can be revived by just pushing its end date out — no
  // credits-left or plan-type restriction. Without this, admins had no extend
  // option for unlimited plans or exhausted-credit plans and were forced to
  // hit "Activate" instead, which silently created a brand-new full-price
  // "sale" for what was really a free grace extension (inflated Finance revenue).
  const canQuickExtend = !!onQuickExtend && plan && !active

  return (
    <Box sx={{
      display: 'flex', alignItems: 'center', gap: 1.25, py: 1, px: 1.5,
      borderBottom: `1px solid ${C.border}`, '&:last-child': { borderBottom: 'none' },
      cursor: 'pointer', '&:hover': { background: 'rgba(255,255,255,0.02)' },
      transition: 'background 0.15s',
    }} onClick={onOpen}>
      {/* Avatar */}
      <Box sx={{
        width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
        background: active ? C.primaryContainer : 'rgba(255,255,255,0.06)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '13px', fontWeight: 800, color: active ? C.purple : C.muted,
      }}>
        {client.name.charAt(0).toUpperCase()}
      </Box>

      {/* Name */}
      <Typography sx={{ fontWeight: 700, fontSize: '13px', color: C.text, flex: 1, minWidth: 0,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {client.name}
      </Typography>

      {/* Plan info: credits remaining. For an EXPIRED plan we surface the
          leftover credits ("изтекъл · остават 3") so the admin knows how many
          to carry over when extending — they never burn. */}
      {plan ? (
        active ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
            {plan.plan_type !== 'unlimited' ? (
              <Typography sx={{ fontSize: '12px', fontWeight: 800, color: isLow ? '#FB923C' : C.purple }}>
                {credits}
              </Typography>
            ) : (
              <Typography sx={{ fontSize: '10px', fontWeight: 700, color: C.text }}>∞</Typography>
            )}
            <Tooltip title={isPaid ? t('markedPaid') : t('markedUnpaid')} arrow>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: isPaid ? C.primary : '#F87171' }} />
            </Tooltip>
          </Box>
        ) : (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, flexShrink: 0 }}>
            <Typography sx={{ fontSize: '10px', fontWeight: 700, color: '#F87171' }}>
              {lang === 'en' ? 'expired' : 'изтекъл'}
            </Typography>
            {plan.plan_type !== 'unlimited' && credits > 0 && (
              <Typography sx={{ fontSize: '11px', fontWeight: 800, color: '#c4e9bf', whiteSpace: 'nowrap' }}>
                · {lang === 'en' ? `${credits} left` : `остават ${credits}`}
              </Typography>
            )}
          </Box>
        )
      ) : (
        <Typography sx={{ fontSize: '10px', color: '#F87171', fontWeight: 700, flexShrink: 0 }}>—</Typography>
      )}

      {/* Actions */}
      <Box sx={{ display: 'flex', gap: 0.25, flexShrink: 0 }}>
        {canQuickExtend && (
          <Tooltip title={
            plan.plan_type === 'unlimited'
              ? (lang === 'en' ? 'Extend — no charge' : 'Удължи — без такса')
              : (lang === 'en' ? `Extend — ${credits} credits left` : `Удължи — остават ${credits} кредита`)
          } arrow>
            <IconButton size="small" onClick={e => { e.stopPropagation(); onQuickExtend(client, plan) }}
              sx={{ color: '#c4e9bf', '&:hover': { color: C.primary, background: 'rgba(196,233,191,0.12)' } }}>
              <CalendarMonthIcon sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        )}
        <IconButton size="small" onClick={e => { e.stopPropagation(); onManage(client, plan) }}
          sx={{ color: C.muted, '&:hover': { color: C.purple } }}>
          <EditIcon sx={{ fontSize: 14 }} />
        </IconButton>
        {onArchive && (
          <Tooltip title={lang === 'en' ? 'Archive' : 'Архивирай'} arrow>
            <IconButton size="small" onClick={e => { e.stopPropagation(); onArchive(client) }}
              sx={{ color: C.muted, '&:hover': { color: '#FBBF24' } }}>
              <Inventory2OutlinedIcon sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        )}
        {onUnarchive && (
          <Tooltip title={lang === 'en' ? 'Restore' : 'Възстанови'} arrow>
            <IconButton size="small" onClick={e => { e.stopPropagation(); onUnarchive(client) }}
              sx={{ color: C.muted, '&:hover': { color: '#c4e9bf' } }}>
              <UnarchiveOutlinedIcon sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        )}
        {onDelete && (
          <IconButton size="small" onClick={e => { e.stopPropagation(); onDelete(client) }}
            sx={{ color: C.muted, '&:hover': { color: '#F87171' } }}>
            <DeleteOutlineIcon sx={{ fontSize: 14 }} />
          </IconButton>
        )}
      </Box>
    </Box>
  )
}

// ── Quick extend dialog ──────────────────────────────────────
// One-purpose dialog for reviving a lapsed plan that still has credits: pick a
// new end date, press once. Deliberately NOT the full plan dialog — no plan type,
// no price, no credits, because none of that changes when you only extend.
function QuickExtendDialog({ open, client, plan, onClose, onExtend, t, lang }) {
  const [date, setDate]     = useState(isoDatePlusDays(30))
  const [saving, setSaving] = useState(false)
  const credits = plan ? creditsRemaining(plan) : 0

  useEffect(() => { if (open) setDate(isoDatePlusDays(30)) }, [open])

  async function save() {
    if (!date) return
    setSaving(true)
    const res = await onExtend(plan.id, date, client.id)
    setSaving(false)
    if (!res?.error) onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
      <DialogTitle sx={{ fontWeight: 700, color: C.text }}>
        {t('extendPlanBtn')}: {client?.name}
      </DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important' }}>
        <Box sx={{ p: 1.5, borderRadius: '10px', background: 'rgba(196,233,191,0.08)', border: '1px solid rgba(196,233,191,0.25)' }}>
          <Typography sx={{ fontSize: '13px', fontWeight: 800, color: '#c4e9bf' }}>
            {plan?.plan_type === 'unlimited'
              ? (lang === 'en' ? 'Unlimited plan' : 'Неограничен план')
              : (lang === 'en' ? `${credits} credits left` : `Остават ${credits} кредита`)}
          </Typography>
          <Typography sx={{ fontSize: '11px', color: C.muted, mt: 0.5 }}>
            {lang === 'en'
              ? 'Kept as-is. Extending only moves the end date — no new plan, no charge.'
              : 'Запазват се. Удължаването само мести крайната дата — без нов план и без сума.'}
          </Typography>
        </Box>
        <TextField label={t('extendTo')} type="date" size="small" fullWidth
          value={date} onChange={e => setDate(e.target.value)}
          InputLabelProps={{ shrink: true }}
          sx={{
            '& .MuiInputBase-input':              { color: C.text },
            '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border },
            '& .MuiInputLabel-root':              { color: C.muted },
            '& .MuiInputBase-input::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' },
          }} />
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ color: C.muted, textTransform: 'none' }}>{t('cancelBtn')}</Button>
        <Button onClick={save} disabled={saving || !date} variant="contained"
          sx={{ background: C.primary, color: C.primaryOn, textTransform: 'none', fontWeight: 700, borderRadius: '100px', px: 3 }}>
          {t('extendPlanBtn')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// ── Admin Schedule Tab ───────────────────────────────────────
function AdminScheduleTab({ t, lang }) {
  const { coaches, showSnackbar, realClients: rc } = useApp()
  const { slots, slotBookings, loadSlots, loadSlotBookings, createSlot,
    createRecurringSlots, deleteSlot, adminAddToSlot, adminRemoveFromSlot } = useBooking()
  const [showCreate,  setShowCreate]  = useState(false)
  const [addTarget,   setAddTarget]   = useState(null)
  const [removeTarget, setRemoveTarget] = useState(null) // { slotId, clientId, name }
  const [loaded,      setLoaded]      = useState(false)
  const [rangeStart,  setRangeStart]  = useState(isoToday())
  const [rangeEnd,    setRangeEnd]    = useState(isoDatePlusDays(13))

  useEffect(() => {
    async function load() {
      const data = await loadSlots(rangeStart, rangeEnd)
      if (data.length) await loadSlotBookings(data.map(s => s.id))
      setLoaded(true)
    }
    load()
  }, [rangeStart, rangeEnd])

  async function handleSave(data) {
    if (data.mode === 'single') {
      const res = await createSlot(data)
      if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
      showSnackbar(t('slotSavedMsg'))
      return {}
    } else {
      const res = await createRecurringSlots(data)
      if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
      showSnackbar(`${t('slotsCreatedMsg')}: ${res.created}`)
      return res
    }
  }

  async function handleDelete(slotId) {
    const res = await deleteSlot(slotId)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return }
    showSnackbar(t('slotDeletedMsg'))
  }

  async function handleAddClient(slotId, clientId, clientName, useCredit, overrideUnpaid) {
    const res = await adminAddToSlot(slotId, clientId, clientName, useCredit, overrideUnpaid)
    if (!res?.error) {
      showSnackbar(`${clientName} записан`)
      await loadSlotBookings([slotId])
    }
    return res
  }

  async function handleRemove(slotId, clientId, returnCredit) {
    const res = await adminRemoveFromSlot(slotId, clientId, returnCredit)
    if (!res?.error) {
      showSnackbar(returnCredit ? 'Отменено — кредитът е върнат' : 'Отменено — кредитът е изгорен')
      await loadSlotBookings([slotId])
    }
    setRemoveTarget(null)
  }

  const grouped = groupByDate(slots)
  const dates   = Object.keys(grouped).sort()

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 2 }}>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setShowCreate(true)}
          sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
          {t('createSlotBtn')}
        </Button>
      </Box>

      {/* Date range */}
      <Box sx={{ display: 'flex', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
        <TextField label={t('dateFrom')} type="date" size="small" value={rangeStart}
          onChange={e => setRangeStart(e.target.value)}
          sx={{ '& .MuiInputBase-input': { color: C.text }, '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border }, '& .MuiInputLabel-root': { color: C.muted }, '& .MuiInputBase-input::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' } }}
          InputLabelProps={{ shrink: true }} />
        <TextField label={t('dateTo')} type="date" size="small" value={rangeEnd}
          onChange={e => setRangeEnd(e.target.value)}
          sx={{ '& .MuiInputBase-input': { color: C.text }, '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border }, '& .MuiInputLabel-root': { color: C.muted }, '& .MuiInputBase-input::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' } }}
          InputLabelProps={{ shrink: true }} />
      </Box>

      {!loaded ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress size={24} sx={{ color: C.primary }} />
        </Box>
      ) : dates.length === 0 ? (
        <Typography sx={{ color: C.muted, textAlign: 'center', py: 4 }}>{t('slotsEmpty')}</Typography>
      ) : (
        dates.map(date => (
          <Box key={date} sx={{ mb: 3 }}>
            <Typography sx={{ fontWeight: 800, fontSize: '14px', color: date === isoToday() ? C.purple : C.text,
              mb: 1, pl: 1, borderLeft: `3px solid ${date === isoToday() ? C.primary : C.border}` }}>
              {dayLabel(date, lang)} · {date}
            </Typography>
            {grouped[date].map(slot => {
              const bookings = slotBookings[slot.id] || []
              const isFull   = (slot.booked_count || 0) >= slot.capacity
              return (
                <Paper key={slot.id} sx={{ mb: 1.5, borderRadius: '14px', border: `1px solid ${C.border}`, overflow: 'hidden' }}>
                  {/* Slot row */}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5 }}>
                    <Box sx={{ minWidth: 60 }}>
                      <Typography sx={{ fontWeight: 800, fontSize: '14px', color: C.text }}>{fmtTime(slot.start_time)}</Typography>
                      <Typography sx={{ fontSize: '11px', color: C.muted }}>{fmtTime(slot.end_time)}</Typography>
                    </Box>
                    <Box sx={{ flex: 1 }}>
                      <Typography sx={{ fontWeight: 700, fontSize: '13px', color: C.text }}>{slot.coach_name}</Typography>
                      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mt: 0.25 }}>
                        <Chip label={`${occupancyStr(slot.booked_count || 0, slot.capacity)}`} size="small"
                          sx={{ fontSize: '10px', height: 18, background: isFull ? 'rgba(248,113,113,0.12)' : C.accentSoft,
                            color: isFull ? '#F87171' : C.purple }} />
                        {slot.notes && <Typography sx={{ fontSize: '11px', color: C.muted, fontStyle: 'italic' }}>{slot.notes}</Typography>}
                      </Box>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 0.5 }}>
                      <Tooltip title={t('addClientToSlot')} arrow>
                        <IconButton size="small" onClick={() => setAddTarget(slot)}
                          sx={{ color: C.muted, '&:hover': { color: C.purple } }}>
                          <PersonAddIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={t('deleteSlotBtn')} arrow>
                        <IconButton size="small" onClick={() => handleDelete(slot.id)}
                          sx={{ color: C.muted, '&:hover': { color: '#F87171' } }}>
                          <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </Tooltip>
                    </Box>
                  </Box>
                  {/* Clients list */}
                  {bookings.length > 0 && (
                    <Box sx={{ borderTop: `1px solid ${C.border}`, px: 2, py: 1 }}>
                      {bookings.map(b => (
                        <Box key={b.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 0.4 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Box sx={{ width: 22, height: 22, borderRadius: '50%', background: C.primaryContainer,
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              fontSize: '10px', fontWeight: 800, color: C.text }}>
                              {b.client_name.charAt(0).toUpperCase()}
                            </Box>
                            <Typography sx={{ fontSize: '13px', color: C.text }}>{bookingLabel(b)}</Typography>
                          </Box>
                          <Tooltip title={t('removeFromSlot')} arrow>
                            <IconButton size="small"
                              onClick={() => setRemoveTarget({ slotId: slot.id, clientId: b.client_id, name: b.client_name, time: `${slot.slot_date} ${slot.start_time?.slice(0,5)}` })}
                              sx={{ color: C.muted, '&:hover': { color: '#F87171' } }}>
                              <PersonRemoveIcon sx={{ fontSize: 13 }} />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      ))}
                    </Box>
                  )}
                </Paper>
              )
            })}
          </Box>
        ))
      )}

      {/* Dialogs */}
      {showCreate && (
        <SlotDialog open={showCreate} onClose={() => setShowCreate(false)} onSave={handleSave} coaches={coaches} t={t} />
      )}
      {addTarget && (
        <AddClientDialog open={!!addTarget} onClose={() => setAddTarget(null)} onAdd={handleAddClient}
          slot={addTarget} realClients={rc} t={t} />
      )}

      {/* Admin remove — credit choice dialog */}
      <Dialog open={!!removeTarget} onClose={() => setRemoveTarget(null)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { background: '#1e1e2e', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px' } }}>
        <DialogTitle sx={{ fontWeight: 800, fontSize: '15px' }}>
          Отмяна на час
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '13px', color: 'rgba(255,255,255,0.7)', mb: 0.5 }}>
            <strong>{removeTarget?.name}</strong> · {removeTarget?.time}
          </Typography>
          <Typography sx={{ fontSize: '13px', color: 'rgba(255,255,255,0.5)' }}>
            Какво да стане с кредита?
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexDirection: 'column', alignItems: 'stretch' }}>
          <Button variant="contained" fullWidth
            onClick={() => handleRemove(removeTarget.slotId, removeTarget.clientId, true)}
            sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
            Върни кредита
          </Button>
          <Button variant="outlined" fullWidth
            onClick={() => handleRemove(removeTarget.slotId, removeTarget.clientId, false)}
            sx={{ borderColor: '#F87171', color: '#F87171', fontWeight: 700,
              '&:hover': { background: 'rgba(248,113,113,0.08)', borderColor: '#F87171' } }}>
            Изгори кредита
          </Button>
          <Button fullWidth onClick={() => setRemoveTarget(null)} sx={{ color: 'rgba(255,255,255,0.4)' }}>
            Откажи
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

function AddClientDialog({ open, onClose, onAdd, slot, realClients: allClients, t }) {
  // Archived clients (lapsed 6+ months, etc.) have no path to a valid plan —
  // don't offer them here, that's how a stale account ends up in a slot.
  const realClients = allClients.filter(c => !c.is_archived)
  const { auth } = useApp()
  const [selId, setSelId] = useState('')
  const [useCredit, setUseCredit] = useState(true)
  const [overrideUnpaid, setOverrideUnpaid] = useState(false)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  async function handleAdd() {
    if (!selId) return
    setLoading(true); setErr('')
    const client = realClients.find(c => c.id === selId)
    const res = await onAdd(slot.id, selId, client.name, useCredit, overrideUnpaid)
    setLoading(false)
    if (res?.error) { setErr(res.error); return }
    onClose(); setSelId(''); setUseCredit(true); setOverrideUnpaid(false)
  }
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
      <DialogTitle sx={{ fontWeight: 700, color: C.text }}>{t('addToSlotTitle')}</DialogTitle>
      <DialogContent>
        {slot && <Typography sx={{ fontSize: '12px', color: C.muted, mb: 1 }}>{slot.slot_date} · {fmtTime(slot.start_time)}</Typography>}
        <FormControl fullWidth size="small" sx={{ mb: 2 }}>
          <InputLabel sx={{ color: C.muted }}>{t('selectClientLbl')}</InputLabel>
          <Select value={selId} onChange={e => setSelId(e.target.value)} label={t('selectClientLbl')}
            sx={{ color: C.text, '.MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}>
            {realClients.map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
          </Select>
        </FormControl>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <input type="checkbox" id="uc2" checked={useCredit} onChange={e => setUseCredit(e.target.checked)} />
          <label htmlFor="uc2" style={{ fontSize: '13px', color: C.muted, cursor: 'pointer' }}>{t('useCredit')}</label>
        </Box>
        {isFullAdmin(auth) && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
            <input type="checkbox" id="overrideUnpaid2" checked={overrideUnpaid} onChange={e => setOverrideUnpaid(e.target.checked)} />
            <label htmlFor="overrideUnpaid2" style={{ fontSize: '13px', color: C.muted, cursor: 'pointer' }}>
              {t('overrideUnpaidLbl') || 'Пропусни блокировката за неплатен план'}
            </label>
          </Box>
        )}
        {err && <Typography sx={{ fontSize: '12px', color: '#F87171', mt: 1 }}>{err}</Typography>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ color: C.muted }}>{t('cancelBtn')}</Button>
        <Button variant="contained" onClick={handleAdd} disabled={!selId || loading}
          sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
          {loading ? <CircularProgress size={16} /> : t('addClientToSlot')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// ── Broadcast Email Dialog ────────────────────────────────────
function BroadcastDialog({ open, onClose, clients, allPlans, t, singleClient }) {
  const [target,   setTarget]   = useState(singleClient ? 'single' : 'free')
  const [subject,  setSubject]  = useState('')
  const [message,  setMessage]  = useState('')
  const [sending,  setSending]  = useState(false)
  const [sent,     setSent]     = useState(false)
  const [progress, setProgress] = useState(0)

  function isFreeClient(c) {
    const mods = c.modules || []
    return mods.length > 0 &&
      !['studio_access', 'program_access', 'booking_access'].some(m => mods.includes(m)) &&
      !allPlans.find(p => p.client_id === c.id && p.status === 'active')
  }

  const recipients = (() => {
    if (singleClient) return singleClient.email ? [singleClient] : []
    const base = clients.filter(c => c.email)
    if (target === 'all')  return base
    if (target === 'free') return base.filter(isFreeClient)
    if (target === 'paid') return base.filter(c => allPlans.find(p => p.client_id === c.id && p.status === 'active'))
    return []
  })()

  async function handleSend() {
    if (!subject.trim() || !message.trim() || recipients.length === 0) return
    setSending(true)
    setProgress(0)
    const html = buildBroadcastHtml(message)
    for (let i = 0; i < recipients.length; i++) {
      const r = recipients[i]
      await DB.syncToMailerLite('send_email', r.email, r.name, {}, subject.trim(), html)
      setProgress(Math.round(((i + 1) / recipients.length) * 100))
    }
    setSending(false)
    setSent(true)
  }

  function handleClose() {
    setTarget(singleClient ? 'single' : 'free')
    setSubject(''); setMessage(''); setSending(false); setSent(false); setProgress(0)
    onClose()
  }

  const inputSx = {
    '& .MuiInputBase-input':               { color: '#e0e0e0' },
    '& .MuiOutlinedInput-notchedOutline':  { borderColor: 'rgba(255,255,255,0.15)' },
    '& .MuiInputLabel-root':               { color: 'rgba(255,255,255,0.4)' },
    '& .MuiInputBase-input::-webkit-scrollbar': { width: '4px' },
  }

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: '#1a1a1a', border: '1px solid rgba(255,255,255,0.1)' } }}>
      <DialogTitle sx={{ fontWeight: 700, color: '#e0e0e0', display: 'flex', alignItems: 'center', gap: 1 }}>
        <EmailIcon sx={{ fontSize: 20, color: '#c4e9bf' }} />
        {t('broadcastTitle')}
      </DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: '8px !important' }}>

        {/* Target selector — only show when not single */}
        {!singleClient && (
          <FormControl component="fieldset">
            <FormLabel sx={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)', mb: 0.5 }}>
              {t('broadcastTargetLbl')}
            </FormLabel>
            <RadioGroup row value={target} onChange={e => setTarget(e.target.value)}>
              {[
                { val: 'all',  label: t('broadcastTargetAll') },
                { val: 'free', label: t('broadcastTargetFree') },
                { val: 'paid', label: t('broadcastTargetPaid') },
              ].map(({ val, label }) => (
                <FormControlLabel key={val} value={val} control={<Radio size="small" sx={{ color: 'rgba(255,255,255,0.4)', '&.Mui-checked': { color: '#c4e9bf' } }} />}
                  label={<Typography sx={{ fontSize: '13px', color: '#ccc' }}>{label}</Typography>} />
              ))}
            </RadioGroup>
          </FormControl>
        )}

        {/* Recipient count */}
        <Typography sx={{ fontSize: '12px', color: 'rgba(255,255,255,0.45)', mt: -1.5 }}>
          {t('broadcastTargetLbl')}: {recipients.length} {recipients.length === 1 ? 'клиент' : 'клиента'}{recipients.length < (singleClient ? 1 : clients.filter(c => c.email).length) && ` (${clients.filter(c => c.email).length - recipients.length} нямат имейл)`}
        </Typography>

        <TextField label={t('broadcastSubject')} size="small" fullWidth
          value={subject} onChange={e => setSubject(e.target.value)} sx={inputSx} />

        <TextField label={t('broadcastMessage')} size="small" fullWidth multiline rows={6}
          value={message} onChange={e => setMessage(e.target.value)} sx={inputSx} />

        {/* Progress bar during send */}
        {sending && (
          <Box>
            <LinearProgress variant="determinate" value={progress}
              sx={{ borderRadius: '4px', height: '6px', backgroundColor: 'rgba(196,233,191,0.15)',
                '& .MuiLinearProgress-bar': { backgroundColor: '#c4e9bf' } }} />
            <Typography sx={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', mt: 0.5 }}>
              {t('broadcastSending')} {progress}%
            </Typography>
          </Box>
        )}

        {sent && (
          <Alert severity="success" sx={{ borderRadius: '10px', background: 'rgba(196,233,191,0.1)', color: '#c4e9bf' }}>
            {t('broadcastSent')}
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
        <Button onClick={handleClose} sx={{ color: 'rgba(255,255,255,0.4)' }}>
          {sent ? 'Затвори' : 'Откажи'}
        </Button>
        {!sent && (
          <Button variant="contained" onClick={handleSend}
            disabled={sending || !subject.trim() || !message.trim() || recipients.length === 0}
            sx={{ background: '#c4e9bf', color: '#0f1c11', fontWeight: 700,
              '&:disabled': { background: 'rgba(196,233,191,0.2)', color: 'rgba(255,255,255,0.3)' } }}>
            {sending ? <CircularProgress size={16} sx={{ color: '#0f1c11' }} /> : t('broadcastSendBtn')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}

// ── Plans Tab ────────────────────────────────────────────────
function PlansTab({ t }) {
  const { realClients, showSnackbar, auth } = useApp()
  const { allPlans, loadAllPlans, activatePlan, extendPlan, adjustCredits, refundPlan } = useBooking()
  const [search,      setSearch]      = useState('')
  const [planDlg,     setPlanDlg]     = useState(null) // { client, plan }
  const [loaded,      setLoaded]      = useState(false)
  const [infoDlg,     setInfoDlg]     = useState(null)

  useEffect(() => {
    loadAllPlans().then(() => setLoaded(true))
  }, [])

  function getClientPlan(clientId) {
    return allPlans.find(p => p.client_id === clientId && p.status === 'active') || null
  }

  async function handleActivate(clientId, planType, from, startCredits, validTo) {
    const res = await activatePlan(clientId, planType, from, startCredits, validTo)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
    showSnackbar(t('planActivatedMsg'))
    return { ok: true }
  }
  async function handleExtend(planId, date) {
    const res = await extendPlan(planId, date)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
    showSnackbar(t('planExtendedMsg'))
    return { ok: true }
  }
  async function handleRefund(planId, amount, reason) {
    const res = await refundPlan(planId, amount, reason)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
    showSnackbar(t('refundedMsg') || 'Възстановено')
    return { ok: true }
  }
  async function handleAdjust(planId, credits) {
    const res = await adjustCredits(planId, credits)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
    showSnackbar(t('creditsAdjustedMsg'))
    return { ok: true }
  }

  const filtered = realClients.filter(c =>
    !c.is_archived && (!search || (c.name || '').toLowerCase().includes(search.trim().toLowerCase()) || (c.email || '').toLowerCase().includes(search.trim().toLowerCase()))
  )

  return (
    <Box>
      <TextField size="small" placeholder={t('searchClientPh')} value={search}
        onChange={e => setSearch(e.target.value)} fullWidth sx={{ mb: 2,
          '& .MuiInputBase-input': { color: C.text },
          '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border } }} />

      {!loaded ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress size={24} sx={{ color: C.primary }} />
        </Box>
      ) : (
        <Paper sx={{ borderRadius: '16px', border: `1px solid ${C.border}`, overflow: 'hidden' }}>
          {filtered.length === 0 ? (
            <Typography sx={{ color: C.muted, p: 3, textAlign: 'center' }}>Няма клиенти</Typography>
          ) : (
            filtered.map(client => {
              const plan = getClientPlan(client.id)
              return (
                <ClientPlanRow key={client.id} client={client} plan={plan} t={t}
                  onOpen={() => setInfoDlg({ client, plan, allClientPlans: allPlans.filter(p => p.client_id === client.id), workouts: client.workouts || [] })}
                  onManage={(c, p) => setPlanDlg({ client: c, plan: p })}
                  />
              )
            })
          )}
        </Paper>
      )}

      {infoDlg && (
        <ClientInfoDialog open={!!infoDlg} onClose={() => setInfoDlg(null)}
          client={infoDlg.client} plan={infoDlg.plan}
          allClientPlans={infoDlg.allClientPlans} workouts={infoDlg.workouts} t={t}
          onMarkPaid={(plan, client) => markPlanPaidShared(plan, client, auth, loadAllPlans, showSnackbar, t)} />
      )}

      {planDlg && (
        <PlanDialog
          open={!!planDlg}
          onClose={() => setPlanDlg(null)}
          onActivate={handleActivate}
          onExtend={handleExtend}
          onAdjust={handleAdjust}
          onRefund={handleRefund}
          onMarkPaid={(plan) => markPlanPaidShared(plan, planDlg.client, auth, loadAllPlans, showSnackbar, t)}
          client={planDlg.client}
          plan={planDlg.plan}
          t={t}
        />
      )}
    </Box>
  )
}

// ── Clients Tab ──────────────────────────────────────────────
// ── Client Module Editor ──────────────────────────────────────
function ClientModuleEditor({ clientId, currentModules, t, lang }) {
  const { updateClientModules, showSnackbar, clients, coaches, assignCoach } = useApp()
  // Always read fresh from context so stale planDlg snapshot doesn't matter
  const liveClient = clients.find(c => c.id === clientId)
  const liveModules = liveClient?.modules || currentModules || []
  const liveAssigned = liveClient?.assigned_coach_id || ''
  // Modules hidden from the admin editor (redundant permission flags). They
  // stay intact in the data + keep being granted by studio plan activation
  // (BookingContext merges ADMIN_MANAGEABLE_MODULES) — we just don't surface
  // a confusing toggle/chip for them here.
  const HIDDEN_EDITOR_MODULES = ['synrg_method']
  const displayModules  = liveModules.filter(m => !HIDDEN_EDITOR_MODULES.includes(m))
  const editableModules = ADMIN_MANAGEABLE_MODULES.filter(k => !HIDDEN_EDITOR_MODULES.includes(k))
  // This editor only ever opens from the studio-plan dialog, so the studio
  // toggles (достъп + записване на час + трекери) start ON by default — the
  // admin shouldn't have to tick them for every new studio client. They can
  // still untick for the rare freemium-only case.
  const STUDIO_DEFAULT = ['studio_access', 'booking_access', 'weight_tracking', 'nutrition_tracking', 'steps_tracking']
  const withStudioDefaults = (base) => [...new Set([...(base || []), ...STUDIO_DEFAULT])]
  const [modules, setModules] = useState(() => withStudioDefaults(liveModules))
  const [assignedId, setAssignedId] = useState(liveAssigned)
  const [open, setOpen] = useState(false)
  // Online (SYNRG Method) test access — 'unknown' until we read program_purchases.
  const [onlineState, setOnlineState] = useState('unknown') // 'unknown' | 'none' | 'active'
  const [onlineBusy, setOnlineBusy] = useState(false)

  // Only real coaches (exclude admin shadow profiles "Админ…")
  const realCoaches = coaches.filter(c => !/^Админ/i.test(c.name))

  function toggleModule(key) {
    setModules(prev => prev.includes(key) ? prev.filter(m => m !== key) : [...prev, key])
  }
  function applyPreset(key) { setModules([...MODULE_PRESETS[key]]) }

  // When the dialog opens, check whether this client already has an active
  // online purchase (the authoritative signal for the online dashboard).
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setOnlineState('unknown')
    DB.getClientPurchases(clientId)
      .then(rows => { if (!cancelled) setOnlineState((rows || []).some(r => r.status === 'active') ? 'active' : 'none') })
      .catch(() => { if (!cancelled) setOnlineState('none') })
    return () => { cancelled = true }
  }, [open, clientId])

  // program_purchases is RLS-locked to service-role writes, so the actual
  // insert/delete is proxied through the grant-test-access Edge Function.
  // The clients-row updates (modules + account_type) stay client-side because
  // anon can write clients and updateClientModules also auto-assigns a coach.
  async function callTestAccess(action) {
    const SB_URL = import.meta.env.VITE_SUPABASE_URL
    const TEST_ACCESS_SECRET = 'c1f9eb83144b372ff116a6e3a139ca9e1ccbef27f127827a'
    const res = await fetch(`${SB_URL}/functions/v1/grant-test-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, action, admin_secret: TEST_ACCESS_SECRET }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`)
    return data
  }

  // Grant the online dashboard to a registered client — writes a test
  // program_purchases row (via Edge Function) + REMOTE_MODULES, the same end
  // state a real Stripe purchase produces (see stripe-webhook).
  async function grantOnline() {
    setOnlineBusy(true)
    try {
      await callTestAccess('grant')
      const merged = [...new Set([...(liveClient?.modules || []), ...REMOTE_MODULES])]
      await updateClientModules(clientId, merged)
      await DB.update('clients', clientId, { account_type: 'online' })
      setModules(merged)
      setOnlineState('active')
      showSnackbar(lang === 'en' ? 'Online access granted (test)' : 'Онлайн достъп даден (тест)')
    } catch (e) {
      showSnackbar((lang === 'en' ? 'Error: ' : 'Грешка: ') + (e?.message || 'grant failed'))
    } finally { setOnlineBusy(false) }
  }

  // Revoke online test access — deletes the purchase row(s) (via Edge Function)
  // and drops the client back to freemium (unless an active studio plan keeps
  // their modules alive).
  async function revokeOnline() {
    setOnlineBusy(true)
    try {
      await callTestAccess('revoke')
      const activePlan = await DB.getClientActivePlan(clientId)
      if (!activePlan) {
        await updateClientModules(clientId, [...FREE_MODULES])
        setModules([...FREE_MODULES])
      }
      await DB.update('clients', clientId, { account_type: null })
      setOnlineState('none')
      showSnackbar(lang === 'en' ? 'Online access removed' : 'Онлайн достъпът е премахнат')
    } catch (e) {
      showSnackbar((lang === 'en' ? 'Error: ' : 'Грешка: ') + (e?.message || 'revoke failed'))
    } finally { setOnlineBusy(false) }
  }

  async function handleSave() {
    await updateClientModules(clientId, modules)
    if (assignedId !== liveAssigned) {
      await assignCoach(clientId, assignedId || null)
    }
    showSnackbar(t('modulesSavedMsg'))
    setOpen(false)
  }

  return (
    <>
      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', alignItems: 'center' }}>
        {displayModules.length > 0 ? displayModules.map(m => (
          <Chip key={m} label={MODULE_DEFS[m]?.[lang === 'bg' ? 'labelBg' : 'labelEn'] || m}
            size="small"
            sx={{ fontSize: '9px', height: '20px', background: C.primaryContainer, color: C.text }} />
        )) : (
          <Chip label={t('noModules')} size="small" variant="outlined"
            sx={{ fontSize: '9px', height: '20px', borderColor: C.border, color: C.muted }} />
        )}
        <IconButton size="small" onClick={() => { setModules(withStudioDefaults(liveModules)); setAssignedId(liveAssigned); setOpen(true) }}
          sx={{ width: 20, height: 20 }}>
          <EditIcon sx={{ fontSize: 12, color: C.muted }} />
        </IconButton>
      </Box>
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px' } }}>
        <DialogTitle sx={{ color: C.text, fontWeight: 700 }}>{t('editModules')}</DialogTitle>
        <DialogContent>
          {/* Coach assignment */}
          <Box sx={{ mb: 2, pb: 2, borderBottom: `1px solid ${C.border}` }}>
            <Typography sx={{ fontSize: '11px', fontWeight: 700, color: C.muted, mb: 0.75, letterSpacing: '0.06em' }}>
              НАЗНАЧЕН ТРЕНЬОР
            </Typography>
            <select
              value={assignedId}
              onChange={e => setAssignedId(e.target.value)}
              style={{
                width: '100%', padding: '8px 10px', fontSize: 13,
                background: C.card, color: C.text, border: `1px solid ${C.border}`,
                borderRadius: 8, outline: 'none',
                appearance: 'none', WebkitAppearance: 'none',
              }}
            >
              <option value="" style={{ background: C.card, color: C.text }}>— без треньор —</option>
              {realCoaches.map(c => (
                <option key={c.id} value={c.id} style={{ background: C.card, color: C.text }}>{c.name}</option>
              ))}
            </select>
          </Box>
          <Box sx={{ display: 'flex', gap: 0.75, mb: 2, flexWrap: 'wrap' }}>
            {Object.entries(MODULE_PRESETS).map(([key]) => (
              <Button key={key} size="small" variant="outlined" onClick={() => applyPreset(key)}
                sx={{ fontSize: '11px', textTransform: 'none', borderColor: C.border, color: C.text,
                  '&:hover': { borderColor: C.purple, color: C.purple } }}>
                {t(`preset_${key}`)}
              </Button>
            ))}
            <Button size="small" variant="outlined" onClick={() => setModules([])}
              sx={{ fontSize: '11px', textTransform: 'none', color: '#F87171', borderColor: 'rgba(248,113,113,0.4)' }}>
              {t('clearAll')}
            </Button>
          </Box>
          {editableModules.map(key => {
            const def = MODULE_DEFS[key]
            if (!def) return null
            return (
              <Box key={key} sx={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                py: 0.75, borderBottom: `1px solid ${C.border}`,
              }}>
                <Typography sx={{ fontSize: '13px', color: C.text }}>
                  {lang === 'bg' ? def.labelBg : def.labelEn}
                </Typography>
                <Switch size="small" checked={modules.includes(key)}
                  onChange={() => toggleModule(key)}
                  sx={{ '& .MuiSwitch-switchBase.Mui-checked': { color: C.primary },
                    '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: C.primary } }} />
              </Box>
            )
          })}

          {/* Online dashboard (SYNRG Method) test access — gated by program_purchases,
              not by the module chips, so it gets its own grant/revoke control. */}
          <Box sx={{ mt: 2, pt: 2, borderTop: `1px solid ${C.border}` }}>
            <Typography sx={{ fontSize: '11px', fontWeight: 700, color: C.muted, mb: 0.5, letterSpacing: '0.06em' }}>
              {lang === 'en' ? 'SYNRG METHOD (ONLINE VIEW)' : 'SYNRG МЕТОД (ОНЛАЙН ИЗГЛЕД)'}
            </Typography>
            <Typography sx={{ fontSize: '11px', color: C.muted, mb: 1, lineHeight: 1.4 }}>
              {lang === 'en'
                ? 'Gives the online dashboard (day/week) as a paid purchase — for testers.'
                : 'Дава онлайн таблото (ден/седмица) като платена покупка — за тестери.'}
            </Typography>
            {onlineState === 'active' ? (
              <Button fullWidth size="small" variant="outlined" disabled={onlineBusy} onClick={revokeOnline}
                sx={{ fontSize: '12px', textTransform: 'none', color: '#F87171', borderColor: 'rgba(248,113,113,0.4)',
                  '&:hover': { borderColor: '#F87171' } }}>
                {onlineBusy ? '...' : (lang === 'en' ? 'Remove online access' : 'Премахни онлайн достъп')}
              </Button>
            ) : (
              <Button fullWidth size="small" variant="contained" disabled={onlineBusy || onlineState === 'unknown'} onClick={grantOnline}
                sx={{ fontSize: '12px', textTransform: 'none', background: C.purple, color: '#0f1c11', fontWeight: 700 }}>
                {onlineBusy ? '...' : onlineState === 'unknown'
                  ? (lang === 'en' ? 'Checking…' : 'Проверка…')
                  : (lang === 'en' ? 'Grant online access (test)' : 'Дай онлайн достъп (тест)')}
              </Button>
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setOpen(false)} sx={{ color: C.muted }}>{t('cancelBtn')}</Button>
          <Button variant="contained" onClick={handleSave}
            sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
            {t('saveBtn')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

function ClientsTab({ t }) {
  const { realClients, showSnackbar, lang, setConfirmDelete, setClientArchived, auth } = useApp()
  const { allPlans, loadAllPlans, activatePlan, extendPlan, adjustCredits, deactivatePlan, refundPlan } = useBooking()
  const [planDlg, setPlanDlg]   = useState(null)
  const [quickExt, setQuickExt] = useState(null) // { client, plan }
  const [loaded, setLoaded]     = useState(false)
  const [clientSearch, setClientSearch] = useState('')
  const [infoDlg, setInfoDlg] = useState(null) // { client, plan, allClientPlans, workouts }

  useEffect(() => { loadAllPlans().then(() => setLoaded(true)) }, [])

  function getClientPlan(clientId) {
    return allPlans.find(p => p.client_id === clientId && p.status === 'active') || null
  }

  // Active plan if any, else the most recent (expired) one — so a lapsed client
  // still shows their leftover credits (which never burn; we extend to use them).
  function getLatestPlan(clientId) {
    const active = getClientPlan(clientId)
    if (active) return active
    const plans = allPlans.filter(p => p.client_id === clientId)
    if (!plans.length) return null
    return plans.slice().sort((a, b) => (b.valid_from || '').localeCompare(a.valid_from || ''))[0]
  }

  const searchMatch = (c) => {
    const q = clientSearch.trim().toLowerCase()
    return !q || (c.name || '').toLowerCase().includes(q) || (c.email || '').toLowerCase().includes(q)
  }

  // Studio vs online vs freemium classification for the client groupings.
  // Authoritative studio signal = a client_plans row (past or present). The
  // studio_access module alone is unreliable (online test grants can carry it),
  // so it only counts as studio when the client is NOT an online client.
  const hasPlanRow      = c => allPlans.some(p => p.client_id === c.id)
  const hasStudioModule = c => { const m = c.modules || []; return m.includes('studio_access') || m.includes('booking_access') }
  // program_access alone is NOT an online signal: the old "Добави план" button
  // wrote it (with studio_access) before the plan was saved, so a closed dialog
  // left the client in no list at all. Online buyers get synrg_method; online
  // test grants get account_type='online'.
  const isOnlineClient  = c => c.account_type === 'online' || (c.modules || []).includes('synrg_method')
  const isStudioClient  = c => hasPlanRow(c) || (hasStudioModule(c) && !isOnlineClient(c))

  const [showArchived, setShowArchived] = useState(false)
  const archived = realClients.filter(c => c.is_archived && searchMatch(c))

  const active = realClients.filter(c => {
    if (c.is_archived || !searchMatch(c)) return false
    const p = getClientPlan(c.id)
    return p && isPlanActive(p)
  })
  // Pending = studio clients (present or past studio access) without an active
  // plan — i.e. awaiting (re)activation. Freemium sign-ups (shown in the
  // dashboard's "Нови регистрации") and online-only clients are excluded.
  const pending = realClients.filter(c => {
    if (c.is_archived || !searchMatch(c)) return false
    const p = getClientPlan(c.id)
    if (p && isPlanActive(p)) return false
    return isStudioClient(c)
  })

  async function handleArchive(client) {
    try {
      await setClientArchived(client.id, true)
      showSnackbar(lang === 'en' ? 'Client archived' : 'Клиентът е архивиран')
    } catch (e) {
      showSnackbar(t('errGeneric') + ': ' + (e?.message || 'archive failed'))
    }
  }
  async function handleUnarchive(client) {
    try {
      await setClientArchived(client.id, false)
      showSnackbar(lang === 'en' ? 'Client restored' : 'Клиентът е възстановен')
    } catch (e) {
      showSnackbar(t('errGeneric') + ': ' + (e?.message || 'unarchive failed'))
    }
  }

  async function handleActivate(clientId, planType, from, startCredits, validTo) {
    const res = await activatePlan(clientId, planType, from, startCredits, validTo)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
    showSnackbar(t('planActivatedMsg'))
    return { ok: true }
  }

  async function handleDeactivate(planId) {
    const res = await deactivatePlan(planId)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return }
    showSnackbar(t('deactivatePlanMsg'))
  }

  async function handleRefund(planId, amount, reason) {
    const res = await refundPlan(planId, amount, reason)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
    showSnackbar(t('refundedMsg') || 'Възстановено')
    return { ok: true }
  }


  function handleDelete(client) {
    setConfirmDelete({ id: client.id, name: client.name })
  }

  return (
    <Box>
      {realClients.length > 5 && (
        <TextField
          fullWidth size="small"
          placeholder={t('searchClientPh')}
          value={clientSearch}
          onChange={e => setClientSearch(e.target.value)}
          sx={{ mb: 2,
            '& .MuiInputBase-input': { fontSize: '13px', py: '8px' },
            '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border },
          }}
        />
      )}
      {/* Pending activation (studio clients without plan) */}
      <Typography sx={{ fontWeight: 700, fontSize: '14px', color: '#F87171', mb: 1 }}>
        {t('pendingActivation')} ({pending.length})
      </Typography>
      {pending.length === 0 ? (
        <Typography sx={{ color: C.muted, fontSize: '13px', mb: 3 }}>{t('noPendingClients')}</Typography>
      ) : (
        <Paper sx={{ borderRadius: '16px', border: `1px solid rgba(248,113,113,0.3)`, overflow: 'hidden', mb: 3 }}>
          {pending.map(client => {
            const expiredPlan = getLatestPlan(client.id)
            return (
              <ClientPlanRow key={client.id} client={client} plan={expiredPlan}
                onOpen={() => setInfoDlg({ client, plan: expiredPlan, allClientPlans: allPlans.filter(p => p.client_id === client.id), workouts: client.workouts || [] })}
                t={t} lang={lang}
                onManage={(c, p) => setPlanDlg({ client: c, plan: p })}
                onQuickExtend={(c, p) => setQuickExt({ client: c, plan: p })}
                onArchive={handleArchive}
                onDelete={handleDelete} />
            )
          })}
        </Paper>
      )}

      {/* Archived clients */}
      {archived.length > 0 && (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, cursor: 'pointer' }}
            onClick={() => setShowArchived(v => !v)}>
            <Typography sx={{ fontWeight: 700, fontSize: '14px', color: C.muted, flex: 1 }}>
              {lang === 'en' ? 'Archived' : 'Архивирани'} ({archived.length})
            </Typography>
            <Typography sx={{ fontSize: '11px', color: C.muted }}>
              {showArchived ? (lang === 'en' ? 'Hide' : 'Скрий') : (lang === 'en' ? 'Show' : 'Покажи')}
            </Typography>
          </Box>
          {showArchived && (
            <Paper sx={{ borderRadius: '16px', border: `1px solid ${C.border}`, overflow: 'hidden', mb: 3, opacity: 0.85 }}>
              {archived.map(client => {
                const plan = getClientPlan(client.id)
                return (
                  <ClientPlanRow key={client.id} client={client} plan={plan}
                    onOpen={() => setInfoDlg({ client, plan, allClientPlans: allPlans.filter(p => p.client_id === client.id), workouts: client.workouts || [] })}
                    t={t} lang={lang}
                    onManage={(c, p) => setPlanDlg({ client: c, plan: p })}
                    onUnarchive={handleUnarchive}
                    onDelete={handleDelete} />
                )
              })}
            </Paper>
          )}
        </>
      )}

      {/* Active clients */}
      <Typography sx={{ fontWeight: 700, fontSize: '14px', color: C.text, mb: 1 }}>
        {t('allClientsLbl')} ({active.length})
      </Typography>
      <Paper sx={{ borderRadius: '16px', border: `1px solid ${C.border}`, overflow: 'hidden' }}>
        {active.map(client => {
          const plan = getClientPlan(client.id)
          return (
            <ClientPlanRow key={client.id} client={client} plan={plan}
              onOpen={() => setInfoDlg({ client, plan, allClientPlans: allPlans.filter(p => p.client_id === client.id), workouts: client.workouts || [] })}
              t={t} lang={lang}
              onManage={(c, p) => setPlanDlg({ client: c, plan: p })}
              onDelete={handleDelete} />
          )
        })}
      </Paper>

      {/* Client info popup */}
      {infoDlg && (
        <ClientInfoDialog open={!!infoDlg} onClose={() => setInfoDlg(null)}
          client={infoDlg.client} plan={infoDlg.plan}
          allClientPlans={infoDlg.allClientPlans} workouts={infoDlg.workouts} t={t}
          onMarkPaid={(plan, client) => markPlanPaidShared(plan, client, auth, loadAllPlans, showSnackbar, t)} />
      )}

      {planDlg && (
        <PlanDialog open={!!planDlg} onClose={() => setPlanDlg(null)}
          onActivate={handleActivate}
          onExtend={async (planId, date) => { const r = await extendPlan(planId, date); if (r?.error) { showSnackbar('Грешка: ' + r.error); return r } showSnackbar(t('planExtendedMsg')); return { ok: true } }}
          onAdjust={async (planId, credits) => { const r = await adjustCredits(planId, credits); if (r?.error) { showSnackbar('Грешка: ' + r.error); return r } showSnackbar(t('creditsAdjustedMsg')); return { ok: true } }}
          onRefund={handleRefund}
          onMarkPaid={(plan) => markPlanPaidShared(plan, planDlg.client, auth, loadAllPlans, showSnackbar, t)}
          client={planDlg.client} plan={planDlg.plan} t={t} />
      )}

      {quickExt && (
        <QuickExtendDialog open={!!quickExt} onClose={() => setQuickExt(null)}
          client={quickExt.client} plan={quickExt.plan} t={t} lang={lang}
          onExtend={async (planId, date, clientId) => {
            const r = await extendPlan(planId, date, clientId)
            if (r?.error) { showSnackbar('Грешка: ' + r.error); return r }
            showSnackbar(t('planExtendedMsg'))
            return { ok: true }
          }} />
      )}
    </Box>
  )
}

// ── Report Tab (full year, history + live) ─────────────────────
// Replaces the 5-year manual spreadsheet. Years before LIVE_YEAR/LIVE_MONTH
// are frozen imports from that spreadsheet (BGN preserved alongside the EUR
// conversion); from Октомври 2026 onward every month is computed live from
// client_plans + expenses + recurring_expenses — nothing to re-type by hand.
const REPORT_LIVE_YEAR = 2026
const REPORT_LIVE_MONTH = 10
// Fixed BGN/EUR peg (1 EUR = 1.95583 BGN) — the historical monthly_financials
// rows are this exact conversion of their own revenue (verified against all
// of 2026's frozen months), so live months get the same лв figure by
// applying it directly instead of leaving it blank once there's no more
// hand-typed spreadsheet row to pull it from.
const BGN_PER_EUR = 1.95583
const REPORT_MONTHS_BG = ['Януари','Февруари','Март','Април','Май','Юни','Юли','Август','Септември','Октомври','Ноември','Декември']
// Labels are prefixed "Трен." — salary columns are already named after the
// same three people, and a bare "Ицко" header twice in one row (once for pay,
// once for session count) read as a duplicate column rather than two metrics.
const TRAINING_COACHES = [
  { dbName: 'Ицко', label: 'Трен. Ицко' },
  { dbName: 'Coach Valentin', label: 'Трен. Валентин' },
  { dbName: 'Coach Momchil', label: 'Трен. Момчил' },
]

// Canonical monthly-expense columns — shared by ExpensesTab (where the team
// types the numbers in every month) and ReportTab (where they're summarised).
// Salaries stay grouped and in team order; everything else is itemised too,
// since ExpensesTab needs per-category inputs even though Отчет later groups
// the non-salary ones into one "Други разходи" column for a readable grid.
const SALARY_PEOPLE = ['Елина', 'Алекс', 'Кари', 'Ицко', 'Валентин', 'Момчил']
const SALARY_LABELS = SALARY_PEOPLE.map(name => `Заплата ${name}`)
const OTHER_EXPENSE_LABELS = ['Наем', 'Ток и вода', 'Счетоводство', 'Осигуровки', 'Амортизация', 'Реклама', 'Оборудване', 'Други']
const MONTHLY_EXPENSE_COLUMNS = [...SALARY_LABELS, ...OTHER_EXPENSE_LABELS]

// Plans that count as this month's revenue — paid, bucketed by the date the
// payment was actually recorded (paid_at, falling back to created_at/
// valid_from for plans marked paid at creation).
function monthPaidPlans(plans, year, month) {
  const monthStart = `${year}-${String(month).padStart(2, '0')}-01`
  const nextM = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`
  return (plans || []).filter(p => {
    if (!p.is_paid) return false
    const d = (p.paid_at || p.created_at || p.valid_from || '').slice(0, 10)
    return d >= monthStart && d < nextM
  })
}

function computeMonthRevenue(plans, year, month) {
  return monthPaidPlans(plans, year, month)
    .reduce((s, p) => s + (Number(p.price) || 0) - (Number(p.refund_amount) || 0), 0)
}

// Names that show up as non-real-client placeholders in bookings/plans
// (generic walk-in slots, trial/online test rows) — excluded ONLY from the
// Отчет active-clients count. Everywhere else in the app (e.g. salary
// formulas elsewhere) these still count as usual — don't touch that.
const REPORT_EXCLUDED_NAMES = new Set(['клиент', 'нов клиент', 'проба'])
function isRealStudioClient(client) {
  if (!client) return false
  if (client.account_type === 'online') return false
  const name = (client.name || '').trim().toLowerCase()
  if (REPORT_EXCLUDED_NAMES.has(name)) return false
  if (/test|тестов/i.test(client.name || '')) return false
  return true
}

function ReportTab({ t, lang }) {
  const { realClients } = useApp()
  const [year, setYear] = useState(REPORT_LIVE_YEAR)
  const [rows, setRows] = useState({})
  const [loading, setLoading] = useState(true)

  useEffect(() => { load() }, [year])

  async function load() {
    setLoading(true)
    const hist = await DB.selectAll('monthly_financials', `&year=eq.${year}&order=month.asc`).catch(() => [])
    const byMonth = {}
    ;(hist || []).forEach(r => { byMonth[r.month] = { ...r, isLive: false } })

    const liveMonths = []
    for (let m = 1; m <= 12; m++) {
      if (year > REPORT_LIVE_YEAR || (year === REPORT_LIVE_YEAR && m >= REPORT_LIVE_MONTH)) liveMonths.push(m)
    }
    if (liveMonths.length) {
      const plans = await DB.selectAll('client_plans').catch(() => [])
      liveMonths.forEach(m => {
        const monthStart = `${year}-${String(m).padStart(2, '0')}-01`
        const nextM = m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, '0')}-01`

        // Revenue — identical logic to Аналитика's monthly bucketing.
        const revenue = computeMonthRevenue(plans, year, m)

        // Expenses — whatever the team typed into the Разходи grid for this
        // month (byMonth[m] was already seeded from `hist` above, if a row
        // exists), plus the tax figure, which is always derived, never typed.
        const taxLabel = t('taxLbl') || 'Данък (10%)'
        const expenses = { ...(byMonth[m]?.expenses_json || {}) }
        const expensesPreTax = Object.values(expenses).reduce((s, v) => s + (Number(v) || 0), 0)
        const tax = Math.max(0, (revenue - expensesPreTax) * 0.10)
        expenses[taxLabel] = Math.round(tax * 100) / 100

        // Active clients — distinct REAL studio clients who PAID a fee this
        // month. Same plan set as revenue (monthPaidPlans), not a date-window
        // overlap — a client only counts the month they actually paid, same
        // as the money does. Test/placeholder/online rows excluded — Отчет
        // only, revenue itself still counts everyone.
        const activeIds = new Set()
        monthPaidPlans(plans, year, m).forEach(p => {
          const client = realClients.find(c => c.id === p.client_id)
          if (isRealStudioClient(client)) activeIds.add(p.client_id)
        })

        byMonth[m] = {
          year, month: m, revenue, revenue_bgn: Math.round(revenue * BGN_PER_EUR * 100) / 100,
          expenses_json: expenses, isLive: true,
          active_clients: activeIds.size,
        }
      })
    }
    setRows(byMonth)
    setLoading(false)
  }

  const fmt = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('bg-BG', { maximumFractionDigits: 2 })
  const monthsShort = REPORT_MONTHS_BG.map(l => l.slice(0, 3))

  // Stable row order: the canonical salary/expense columns (same order as the
  // Разходи input grid), then tax, then anything else found in any month's
  // data (e.g. historical rows from the old spreadsheet with older category
  // names) — so nothing from history is silently dropped.
  const taxLabel = t('taxLbl') || 'Данък (10%)'
  const expenseLabels = (() => {
    const order = [...MONTHLY_EXPENSE_COLUMNS, taxLabel]
    const seen = new Set(order)
    const extra = []
    Object.values(rows).forEach(row => {
      Object.keys(row.expenses_json || {}).forEach(k => {
        if (!seen.has(k)) { seen.add(k); extra.push(k) }
      })
    })
    return [...order, ...extra]
  })()

  // Salaries stay visible as their own line (each person's pay matters on its
  // own); everything else the team fills in via "Разходи" collapses into one
  // grouped total, so the grid doesn't grow a column per utility bill.
  const isSalaryLabel = (label) => /^запл/i.test((label || '').trim())
  const salaryLabels = expenseLabels.filter(isSalaryLabel)
  const otherLabels = expenseLabels.filter(l => l !== taxLabel && !isSalaryLabel(l))

  // Annual column — sums across all 12 months (averages for the two headcount
  // metrics, since summing a monthly snapshot count doesn't mean anything).
  const annual = (() => {
    let revenue = 0, revenueBgn = 0, hasBgn = false, expensesTotal = 0
    const expenseSums = {}
    let activeSum = 0, activeCount = 0
    for (let m = 1; m <= 12; m++) {
      const row = rows[m]
      if (!row) continue
      revenue += Number(row.revenue) || 0
      if (row.revenue_bgn != null) { revenueBgn += Number(row.revenue_bgn) || 0; hasBgn = true }
      Object.entries(row.expenses_json || {}).forEach(([k, v]) => {
        expenseSums[k] = (expenseSums[k] || 0) + (Number(v) || 0)
        expensesTotal += Number(v) || 0
      })
      if (row.active_clients != null) { activeSum += row.active_clients; activeCount++ }
    }
    return {
      revenue, revenueBgn: hasBgn ? revenueBgn : null, expenseSums, expensesTotal,
      profit: revenue - expensesTotal,
      activeAvg: activeCount ? Math.round(activeSum / activeCount) : null,
    }
  })()
  const annualLabel = t('reportAnnualLbl') || 'Годишно'

  // Columns = metrics (Excel-style: months run down the left, metrics run
  // across the top — keeps the whole year readable without a wide,
  // horizontally-scrolling table).
  const expTotalOf = (row) => Object.values(row?.expenses_json || {}).reduce((s, v) => s + (Number(v) || 0), 0)
  const columns = [
    {
      key: 'revenue', label: t('revenueLbl') || 'Приход', bold: true,
      render: row => (
        <>
          <Box component="span" sx={{ fontWeight: 700 }}>{fmt(row.revenue)} €</Box>
          {row.revenue_bgn != null && (
            <Box component="span" sx={{ color: C.muted, fontSize: '9px', ml: 0.5 }}>({fmt(row.revenue_bgn)} лв)</Box>
          )}
        </>
      ),
      annual: () => (
        <>
          {fmt(annual.revenue)} €
          {annual.revenueBgn != null && <Box component="span" sx={{ color: C.muted, fontSize: '9px', ml: 0.5 }}>({fmt(annual.revenueBgn)} лв)</Box>}
        </>
      ),
    },
    ...salaryLabels.map(label => ({
      key: label, label,
      render: row => { const v = row.expenses_json?.[label]; return v ? `${fmt(v)} €` : '–' },
      annual: () => { const v = annual.expenseSums[label]; return v ? `${fmt(v)} €` : '–' },
    })),
    {
      key: 'otherExp', label: t('otherExpensesLbl') || 'Други разходи',
      render: row => {
        const v = otherLabels.reduce((s, l) => s + (Number(row.expenses_json?.[l]) || 0), 0)
        return v ? `${fmt(v)} €` : '–'
      },
      annual: () => {
        const v = otherLabels.reduce((s, l) => s + (Number(annual.expenseSums[l]) || 0), 0)
        return v ? `${fmt(v)} €` : '–'
      },
    },
    {
      key: taxLabel, label: taxLabel,
      render: row => { const v = row.expenses_json?.[taxLabel]; return v ? `${fmt(v)} €` : '–' },
      annual: () => { const v = annual.expenseSums[taxLabel]; return v ? `${fmt(v)} €` : '–' },
    },
    {
      key: 'totalExp', label: t('totalExpensesLbl') || 'Общо разходи', bold: true,
      render: row => `${fmt(expTotalOf(row))} €`,
      annual: () => `${fmt(annual.expensesTotal)} €`,
    },
    {
      key: 'profit', label: t('profitLbl') || 'Печалба', bold: true,
      render: row => {
        const profit = (Number(row.revenue) || 0) - expTotalOf(row)
        return <Box component="span" sx={{ color: profit >= 0 ? C.primary : '#F87171' }}>{fmt(profit)} €</Box>
      },
      annual: () => <Box component="span" sx={{ color: annual.profit >= 0 ? C.primary : '#F87171' }}>{fmt(annual.profit)} €</Box>,
    },
    {
      key: 'active', label: t('reportActiveClientsLbl') || 'Активни клиенти',
      render: row => {
        if (row.active_clients == null) return '–'
        return row.active_clients_approx
          ? <Box component="span" title={t('approxActiveHint') || 'Приблизително — не всички плащания от онзи месец имат дигитален запис'} sx={{ color: C.muted }}>~{row.active_clients}</Box>
          : row.active_clients
      },
      annual: () => annual.activeAvg != null ? annual.activeAvg : '–',
    },
  ]

  const headCellSx = {
    px: 1, py: 0.6, textAlign: 'right', whiteSpace: 'nowrap',
    borderBottom: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`,
    fontSize: '10px', fontWeight: 800, color: C.muted,
  }
  const monthCellSx = {
    px: 1, py: 0.6, textAlign: 'left', whiteSpace: 'nowrap', fontWeight: 700,
    borderBottom: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`,
    fontSize: '11px', color: C.text,
    position: 'sticky', left: 0, background: C.card, zIndex: 1,
  }
  const cellSx = {
    px: 1, py: 0.6, textAlign: 'right', whiteSpace: 'nowrap',
    borderBottom: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`,
    fontSize: '11px', color: C.text,
  }
  const annualRowSx = { background: 'rgba(196,233,191,0.06)' }

  return (
    <Box>
      {/* Year nav */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, mb: 2 }}>
        <IconButton size="small" onClick={() => setYear(y => y - 1)} sx={{ color: C.muted }}>‹</IconButton>
        <Typography sx={{ fontSize: '18px', fontWeight: 800, color: C.text, fontFamily: "'MontBlanc', sans-serif" }}>{year}</Typography>
        <IconButton size="small" onClick={() => setYear(y => y + 1)} sx={{ color: C.muted }}>›</IconButton>
      </Box>

      {loading ? (
        <Typography sx={{ color: C.muted, py: 4, textAlign: 'center' }}>…</Typography>
      ) : (
        <Box sx={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: '12px' }}>
          <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
            <Box component="thead">
              <Box component="tr">
                <Box component="th" sx={{ ...monthCellSx, zIndex: 2 }} />
                {columns.map(col => (
                  <Box component="th" key={col.key} sx={headCellSx}>{col.label}</Box>
                ))}
              </Box>
            </Box>
            <Box component="tbody">
              {monthsShort.map((label, i) => {
                const m = i + 1
                const row = rows[m]
                return (
                  <Box component="tr" key={m}>
                    <Box component="th" sx={monthCellSx}>
                      {label}
                      {row?.isLive && (
                        <Box component="span" sx={{ ml: 0.5, fontSize: '8px', fontWeight: 700, color: C.primary }}>●</Box>
                      )}
                    </Box>
                    {columns.map(col => (
                      <Box component="td" key={col.key} sx={{ ...cellSx, fontWeight: col.bold ? 700 : 400 }}>
                        {row ? col.render(row) : '–'}
                      </Box>
                    ))}
                  </Box>
                )
              })}
              {/* Годишно total row */}
              <Box component="tr" sx={annualRowSx}>
                <Box component="th" sx={{ ...monthCellSx, fontWeight: 800, background: C.card }}>{annualLabel}</Box>
                {columns.map(col => (
                  <Box component="td" key={col.key} sx={{ ...cellSx, fontWeight: 800 }}>{col.annual()}</Box>
                ))}
              </Box>
            </Box>
          </Box>
        </Box>
      )}

    </Box>
  )
}

// ── Analytics Tab (monthly) ───────────────────────────────────
function AnalyticsTab({ t }) {
  const { allPlans, loadAllPlans } = useBooking()
  const { realClients } = useApp()
  const [monthFinancials,   setMonthFinancials]    = useState(null)
  const [programPurchases,  setProgramPurchases]  = useState([])
  const [appEvents,         setAppEvents]         = useState([])
  const [featureDays,       setFeatureDays]       = useState(30)
  const [month, setMonth] = useState(() => {
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })

  useEffect(() => {
    loadAllPlans()
    DB.selectAll('program_purchases').then(rows => setProgramPurchases(rows || [])).catch(() => {})
    DB.selectAll('app_events', '&select=event,client_id,created_at&order=created_at.desc&limit=100000')
      .catch(() => []).then(rows => setAppEvents(rows || []))
  }, []) // eslint-disable-line

  // Filter by selected month
  const monthStart = `${month}-01`
  const nextMonth = (() => {
    const [y, m] = month.split('-').map(Number)
    return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
  })()

  // Expenses now live in monthly_financials (typed in via the Разходи grid) —
  // re-fetch whenever the selected month changes.
  useEffect(() => {
    const [y, m] = month.split('-').map(Number)
    DB.selectAll('monthly_financials', `&year=eq.${y}&month=eq.${m}`).catch(() => [])
      .then(rows => setMonthFinancials(rows?.[0] || null))
  }, [month])

  // Bucket revenue by the date the payment was actually recorded. paid_at is
  // set at the moment a plan is marked paid, which is the true payment date;
  // created_at is only a fallback for plans marked paid at creation (no
  // separate paid_at), e.g. a plan created Sep 28 but not paid until Oct 3
  // must count as October revenue, not September.
  const monthPlans = allPlans.filter(p => {
    if (!p.is_paid) return false
    const d = (p.paid_at || p.created_at || p.valid_from || '').slice(0, 10)
    return d >= monthStart && d < nextMonth
  })

  // Net of any refund — a partially refunded plan (e.g. 154 paid, 115
  // refunded after 2 sessions) must count the 39 kept, not the full price.
  const revenue = monthPlans.reduce((sum, p) => sum + (Number(p.price) || 0) - (Number(p.refund_amount) || 0), 0)
  const expTotal = Object.values(monthFinancials?.expenses_json || {}).reduce((sum, v) => sum + (Number(v) || 0), 0)
  const profit = revenue - expTotal

  // ── Extra metrics ──────────────────────────────────────────
  // Online revenue (program_purchases) for month
  const onlineOrders = programPurchases.filter(o => {
    const d = (o.created_at || '').slice(0, 10)
    return d >= monthStart && d < nextMonth &&
      (o.status === 'paid' || o.status === 'complete' || o.status === 'succeeded')
  })
  const onlineRev = onlineOrders.reduce((s, o) => s + (Number(o.amount_total || o.amount || 0) / 100), 0)

  // Conversion rate
  const activePlanIds = new Set(allPlans.filter(p => isPlanActive(p)).map(p => p.client_id))
  const paidCount  = activePlanIds.size
  const convRate   = realClients.length ? Math.round(paidCount / realClients.length * 100) : 0

  // Active clients last 30 days
  const thirtyAgo = new Date(Date.now() - 30 * 86400000)
  function lastActiveDate(c) {
    const dates = [
      ...(c.meals      || []).map(m => m.date),
      ...(c.weightLogs || []).map(w => w.date),
      ...(c.stepsLogs  || []).map(s => s.date),
      ...(c.workouts   || []).map(w => w.date),
    ].filter(Boolean)
    if (!dates.length) return null
    return dates.sort((a, b) => parseDate(b) - parseDate(a))[0]
  }
  const activeCount = realClients.filter(c => {
    const last = lastActiveDate(c)
    return last && parseDate(last) >= thirtyAgo
  }).length

  // Plan breakdown — every type (legacy AND the new price tiers), so a
  // client on '8_new'/'12_new'/'4' isn't silently excluded from the chart
  // while still being counted in the Paper's own (N) header above it.
  const activePlans = allPlans.filter(p => isPlanActive(p))
  const planTotal   = activePlans.length || 1
  const PLAN_BREAKDOWN_ORDER = ['8', '8_new', '4', '12', '12_new', 'unlimited']
  const PLAN_BREAKDOWN_COLORS = {
    '8': '#60A5FA', '8_new': '#93C5FD', '4': '#FBBF24',
    '12': '#aaa9cd', '12_new': '#C8C5FF', 'unlimited': '#c4e9bf',
  }
  function typicalPrice(planType, plans) {
    const prices = plans.filter(p => p.plan_type === planType).map(p => Number(p.price) || 0)
    if (!prices.length) return DEFAULT_PRICES[planType] ?? 0
    const counts = {}
    prices.forEach(p => { counts[p] = (counts[p] || 0) + 1 })
    return Number(Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0])
  }
  const planBreakdown = PLAN_BREAKDOWN_ORDER
    .map(planType => ({
      planType,
      label: `${planLabel(planType, t)} · ${typicalPrice(planType, activePlans)}€`,
      count: activePlans.filter(p => p.plan_type === planType).length,
      color: PLAN_BREAKDOWN_COLORS[planType],
    }))
    .filter(row => row.count > 0)

  // ── Feature usage analytics ────────────────────────────────
  const featureCutoff  = new Date(Date.now() - featureDays * 86400000)
  const allRealClients = realClients.filter(c => !c.is_coach)
  const totalClients   = allRealClients.length

  function uniqClients(rows, dateField) {
    return new Set(rows.filter(r => {
      const raw = r[dateField]
      if (!raw) return false
      const d = typeof raw === 'string' && raw.includes('T') ? new Date(raw) : parseDate(raw)
      return d && d >= featureCutoff
    }).map(r => r.client_id)).size
  }

  const allMealsFlat    = allRealClients.flatMap(c => (c.meals     || []).map(m => ({ client_id: c.id, date: m.date })))
  const allWeightsFlat  = allRealClients.flatMap(c => (c.weightLogs|| []).map(w => ({ client_id: c.id, date: w.date })))
  const allStepsFlat    = allRealClients.flatMap(c => (c.stepsLogs || []).map(s => ({ client_id: c.id, date: s.date })))
  const allWorkoutsFlat = allRealClients.flatMap(c => (c.workouts  || []).map(w => ({ client_id: c.id, date: w.date })))

  const featureRows = [
    { key: 'workouts', label: 'Тренировки', color: '#c4e9bf', count: uniqClients(allWorkoutsFlat, 'date') },
    { key: 'food',     label: 'Храна',      color: '#c4e9bf', count: uniqClients(allMealsFlat,    'date') },
    { key: 'weight',   label: 'Тегло',      color: '#c4e9bf', count: uniqClients(allWeightsFlat,  'date') },
    { key: 'steps',    label: 'Крачки',     color: '#c4e9bf', count: uniqClients(allStepsFlat,    'date') },
    { key: 'ranking',  label: 'Класация',   color: '#aaa9cd', count: uniqClients(appEvents.filter(e => e.event === 'ranking_viewed'),  'created_at') },
    { key: 'feed',     label: 'Стена',      color: '#aaa9cd', count: uniqClients(appEvents.filter(e => e.event === 'feed_viewed'),     'created_at') },
    { key: 'program',  label: 'Програми',   color: '#aaa9cd', count: uniqClients(appEvents.filter(e => e.event === 'program_opened'), 'created_at') },
    { key: 'lesson',   label: 'Уроци',      color: '#aaa9cd', count: uniqClients(appEvents.filter(e => e.event === 'lesson_viewed'),  'created_at') },
    { key: 'recipe',   label: 'Рецепти',    color: '#aaa9cd', count: uniqClients(appEvents.filter(e => e.event === 'recipe_opened'),  'created_at') },
    { key: 'resource', label: 'Ресурси',    color: '#aaa9cd', count: uniqClients(appEvents.filter(e => e.event === 'resource_opened'),'created_at') },
  ].sort((a, b) => b.count - a.count)

  // Month navigation
  const prevMonth = () => {
    const [y, m] = month.split('-').map(Number)
    setMonth(m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`)
  }
  const nextMonthFn = () => {
    const [y, m] = month.split('-').map(Number)
    setMonth(m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`)
  }

  const MONTH_NAMES_BG = ['', 'Януари', 'Февруари', 'Март', 'Април', 'Май', 'Юни', 'Юли', 'Август', 'Септември', 'Октомври', 'Ноември', 'Декември']
  const [y, m] = month.split('-').map(Number)
  const monthLabel = `${MONTH_NAMES_BG[m]} ${y}`

  const bigBox = (label, value, positive) => (
    <Paper sx={{
      p: 2.5, borderRadius: '16px',
      border: `1px solid ${positive ? C.primaryA20 : 'rgba(248,113,113,0.25)'}`,
      background: positive
        ? 'linear-gradient(135deg, rgba(170,169,205,0.08) 0%, rgba(170,169,205,0.03) 100%)'
        : 'linear-gradient(135deg, rgba(248,113,113,0.08) 0%, rgba(248,113,113,0.03) 100%)',
    }}>
      <Typography sx={{ fontSize: '10px', color: C.muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.8px', mb: 0.75 }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: '36px', fontWeight: 800, color: positive ? C.text : '#F87171',
        fontFamily: "'MontBlanc', sans-serif", lineHeight: 1, letterSpacing: '-1px' }}>
        {value} <Typography component="span" sx={{ fontSize: '18px', fontWeight: 600,
          color: positive ? C.text : '#F87171', fontFamily: "'MontBlanc', sans-serif" }}>€</Typography>
      </Typography>
    </Paper>
  )

  const miniStat = (label, value, unit = '') => (
    <Paper sx={{ p: 2, borderRadius: '14px', flex: 1, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.02)' }}>
      <Typography sx={{ fontSize: '10px', color: C.muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', mb: 0.5 }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: '22px', fontWeight: 800, color: C.text, fontFamily: "'MontBlanc', sans-serif", lineHeight: 1 }}>
        {value}<Typography component="span" sx={{ fontSize: '14px', fontWeight: 600, color: C.muted }}>{unit}</Typography>
      </Typography>
    </Paper>
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Month selector */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
        <IconButton size="small" onClick={prevMonth} sx={{ color: C.muted }}>
          <Typography sx={{ fontSize: '18px', fontWeight: 800 }}>‹</Typography>
        </IconButton>
        <Typography sx={{ fontSize: '16px', fontWeight: 800, color: C.text, minWidth: '160px', textAlign: 'center' }}>
          {monthLabel}
        </Typography>
        <IconButton size="small" onClick={nextMonthFn} sx={{ color: C.muted }}>
          <Typography sx={{ fontSize: '18px', fontWeight: 800 }}>›</Typography>
        </IconButton>
      </Box>

      {bigBox(t('totalRevenueLbl'), revenue, true)}
      {bigBox(t('totalExpensesLbl'), expTotal, false)}

      {/* Profit/Loss */}
      <Paper sx={{
        p: 2.5, borderRadius: '16px', textAlign: 'center',
        border: `1px solid ${profit >= 0 ? C.primaryA20 : 'rgba(248,113,113,0.25)'}`,
      }}>
        <Typography sx={{ fontSize: '10px', color: C.muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.8px', mb: 0.5 }}>
          {profit >= 0 ? t('profitLbl') : t('lossLbl')}
        </Typography>
        <Typography sx={{ fontSize: '28px', fontWeight: 800, color: profit >= 0 ? C.text : '#F87171',
          fontFamily: "'MontBlanc', sans-serif" }}>
          {profit >= 0 ? '+' : ''}{profit} €
        </Typography>
      </Paper>

      {/* ── Extra metrics ── */}
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
        {miniStat(t('conversionLbl'), `${convRate}`, '%')}
        {miniStat(t('activeClientsLbl'), activeCount)}
        {miniStat(t('onlineRevenueLbl'), onlineRev.toFixed(0), ' €')}
      </Box>

      {/* Studio vs Online revenue split */}
      {(revenue > 0 || onlineRev > 0) && (
        <Paper sx={{ p: 2, borderRadius: '14px', border: `1px solid ${C.border}` }}>
          <Typography sx={{ fontSize: '10px', color: C.muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', mb: 1.5 }}>
            {t('studioRevenueLbl')} vs {t('onlineRevenueLbl')}
          </Typography>
          {[
            { label: t('studioRevenueLbl'), val: revenue,    color: '#aaa9cd' },
            { label: t('onlineRevenueLbl'), val: onlineRev,  color: '#c4e9bf' },
          ].map(({ label, val, color }) => {
            const total = Math.max(revenue + onlineRev, 1)
            const pct = Math.round(val / total * 100)
            return (
              <Box key={label} sx={{ mb: 1 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.4 }}>
                  <Typography sx={{ fontSize: '12px', color: C.muted }}>{label}</Typography>
                  <Typography sx={{ fontSize: '12px', fontWeight: 700, color }}>{val.toFixed(0)} € ({pct}%)</Typography>
                </Box>
                <LinearProgress variant="determinate" value={pct}
                  sx={{ borderRadius: '4px', height: '5px', backgroundColor: 'rgba(255,255,255,0.07)',
                    '& .MuiLinearProgress-bar': { backgroundColor: color } }} />
              </Box>
            )
          })}
        </Paper>
      )}

      {/* Feature usage */}
      <Paper sx={{ p: 2, borderRadius: '14px', border: `1px solid ${C.border}`, mt: 1 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
          <Typography sx={{ fontSize: '10px', color: C.muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px' }}>
            Използване на функциите
          </Typography>
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            {[7, 30, 90].map(d => (
              <Box key={d} onClick={() => setFeatureDays(d)} sx={{
                px: 1.5, py: 0.3, borderRadius: '100px', cursor: 'pointer', fontSize: '11px', fontWeight: 700,
                background: featureDays === d ? C.accent : 'transparent',
                color:      featureDays === d ? '#000'   : C.muted,
                border:     `1px solid ${featureDays === d ? C.accent : C.border}`,
                transition: 'all 0.15s',
              }}>{d}д</Box>
            ))}
          </Box>
        </Box>
        {featureRows.map((row, i) => {
          const pct = totalClients ? Math.round(row.count / totalClients * 100) : 0
          return (
            <Box key={row.key} sx={{ mb: i === featureRows.length - 1 ? 0 : 1.5 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.4 }}>
                <Typography sx={{ fontSize: '12px', color: C.text, fontWeight: 600 }}>{row.label}</Typography>
                <Typography sx={{ fontSize: '12px', color: C.muted }}>
                  {row.count} / {totalClients}
                  <Box component="span" sx={{ ml: 0.8, color: row.count > 0 ? row.color : C.muted, fontWeight: 700 }}>
                    {pct}%
                  </Box>
                </Typography>
              </Box>
              <LinearProgress variant="determinate" value={pct}
                sx={{ borderRadius: '4px', height: '5px', backgroundColor: 'rgba(255,255,255,0.07)',
                  '& .MuiLinearProgress-bar': { backgroundColor: row.count > 0 ? row.color : 'rgba(255,255,255,0.12)', borderRadius: '4px' } }} />
            </Box>
          )
        })}
      </Paper>

      {/* Plan breakdown */}
      {activePlans.length > 0 && (
        <Paper sx={{ p: 2, borderRadius: '14px', border: `1px solid ${C.border}` }}>
          <Typography sx={{ fontSize: '10px', color: C.muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', mb: 1.5 }}>
            {t('planBreakdownLbl')} ({activePlans.length})
          </Typography>
          {planBreakdown.map(({ label, count, color }) => {
            const pct = Math.round(count / planTotal * 100)
            return (
              <Box key={label} sx={{ mb: 1 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.4 }}>
                  <Typography sx={{ fontSize: '12px', color: C.muted }}>{label}</Typography>
                  <Typography sx={{ fontSize: '12px', fontWeight: 700, color }}>{count} ({pct}%)</Typography>
                </Box>
                <LinearProgress variant="determinate" value={pct}
                  sx={{ borderRadius: '4px', height: '5px', backgroundColor: 'rgba(255,255,255,0.07)',
                    '& .MuiLinearProgress-bar': { backgroundColor: color } }} />
              </Box>
            )
          })}
        </Paper>
      )}
    </Box>
  )
}

// ── Expenses Tab — monthly input grid ───────────────────────────
// One row per month, one column per category (salaries grouped first, in
// team order), filled in by hand. Writes straight into monthly_financials,
// the same table Отчет reads — so there's exactly one place expense numbers
// live, not a dated list that then has to be re-aggregated per month.
function ExpensesTab({ t }) {
  const { showSnackbar } = useApp()
  const [year, setYear] = useState(REPORT_LIVE_YEAR)
  const [rowsByMonth, setRowsByMonth] = useState({})
  const [loading, setLoading] = useState(true)

  useEffect(() => { load() }, [year])

  async function load() {
    setLoading(true)
    const hist = await DB.selectAll('monthly_financials', `&year=eq.${year}&order=month.asc`).catch(() => [])
    const byMonth = {}
    for (let m = 1; m <= 12; m++) {
      const existing = (hist || []).find(r => r.month === m)
      byMonth[m] = existing
        ? { id: existing.id, expenses_json: { ...(existing.expenses_json || {}) } }
        : { id: null, expenses_json: {} }
    }
    setRowsByMonth(byMonth)
    setLoading(false)
  }

  // A month locks a couple of months after it ends — long enough to still
  // catch up on a month that wasn't fully filled in on time, but old enough
  // that settled numbers from further back can't be edited by accident.
  const EXPENSES_LOCK_GRACE_MONTHS = 2
  const now = new Date()
  const monthsAgo = (y, m) => (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m)
  function isMonthClosed(m) {
    return monthsAgo(year, m) > EXPENSES_LOCK_GRACE_MONTHS
  }

  function handleCellChange(month, label, value) {
    setRowsByMonth(prev => ({
      ...prev,
      [month]: { ...prev[month], expenses_json: { ...prev[month].expenses_json, [label]: value } },
    }))
  }

  async function handleCellBlur(month, label) {
    const row = rowsByMonth[month]
    const amount = Number(row.expenses_json[label]) || 0
    const cleaned = { ...row.expenses_json }
    if (amount) cleaned[label] = amount; else delete cleaned[label]
    try {
      if (row.id) {
        await DB.update('monthly_financials', row.id, { expenses_json: cleaned })
        setRowsByMonth(prev => ({ ...prev, [month]: { ...prev[month], expenses_json: cleaned } }))
      } else {
        const created = await DB.insert('monthly_financials', {
          year, month, revenue: 0, expenses_json: cleaned, source: 'computed',
        })
        setRowsByMonth(prev => ({ ...prev, [month]: { ...prev[month], id: created?.id, expenses_json: cleaned } }))
      }
    } catch {
      showSnackbar?.(t('saveFailedMsg') || 'Неуспешен запис')
    }
  }

  const fmt = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('bg-BG', { maximumFractionDigits: 2 })
  const monthsShort = REPORT_MONTHS_BG.map(l => l.slice(0, 3))

  const labelCellSx = {
    px: 1, py: 0.6, textAlign: 'left', whiteSpace: 'nowrap', fontWeight: 700,
    borderBottom: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`,
    fontSize: '11px', color: C.text,
    position: 'sticky', left: 0, background: C.card, zIndex: 1,
  }
  const headCellSx = {
    px: 1, py: 0.6, textAlign: 'right', whiteSpace: 'nowrap',
    borderBottom: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`,
    fontSize: '10px', fontWeight: 800, color: C.muted,
  }
  const inputCellSx = {
    px: 0.5, py: 0.4, borderBottom: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`,
  }
  const computedCellSx = {
    px: 1, py: 0.6, textAlign: 'right', whiteSpace: 'nowrap',
    borderBottom: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`,
    fontSize: '11px', fontWeight: 700, color: C.text,
  }

  return (
    <Box>
      {/* Year nav */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, mb: 2 }}>
        <IconButton size="small" onClick={() => setYear(y => y - 1)} sx={{ color: C.muted }}>‹</IconButton>
        <Typography sx={{ fontSize: '18px', fontWeight: 800, color: C.text, fontFamily: "'MontBlanc', sans-serif" }}>{year}</Typography>
        <IconButton size="small" onClick={() => setYear(y => y + 1)} sx={{ color: C.muted }}>›</IconButton>
      </Box>

      {loading ? (
        <Typography sx={{ color: C.muted, py: 4, textAlign: 'center' }}>…</Typography>
      ) : (
        <Box sx={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: '12px' }}>
          <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
            <Box component="thead">
              <Box component="tr">
                <Box component="th" sx={{ ...labelCellSx, zIndex: 2 }} />
                {MONTHLY_EXPENSE_COLUMNS.map(label => (
                  <Box component="th" key={label} sx={headCellSx}>{label}</Box>
                ))}
                <Box component="th" sx={headCellSx}>{t('totalExpensesLbl') || 'Разход'}</Box>
              </Box>
            </Box>
            <Box component="tbody">
              {monthsShort.map((label, i) => {
                const m = i + 1
                const row = rowsByMonth[m] || { expenses_json: {} }
                const expTotal = Object.values(row.expenses_json).reduce((s, v) => s + (Number(v) || 0), 0)
                const closed = isMonthClosed(m)
                return (
                  <Box component="tr" key={m}>
                    <Box component="th" sx={labelCellSx}>
                      {label}
                      {closed && (
                        <LockOutlinedIcon titleAccess={t('monthClosedHint') || 'Приключен месец'}
                          sx={{ fontSize: '11px', color: C.muted, ml: 0.5, verticalAlign: 'middle' }} />
                      )}
                    </Box>
                    {MONTHLY_EXPENSE_COLUMNS.map(col => (
                      <Box component="td" key={col} sx={inputCellSx}>
                        {closed ? (
                          <Box sx={{ width: '64px', textAlign: 'right', fontSize: '11px', color: C.muted, px: '6px', py: '3px' }}>
                            {row.expenses_json[col] ? fmt(row.expenses_json[col]) : '–'}
                          </Box>
                        ) : (
                          <Box
                            component="input"
                            type="number"
                            placeholder="0"
                            value={row.expenses_json[col] ?? ''}
                            onChange={e => handleCellChange(m, col, e.target.value)}
                            onBlur={() => handleCellBlur(m, col)}
                            sx={{
                              width: '64px', textAlign: 'right', fontSize: '11px',
                              background: 'rgba(255,255,255,0.05)', border: `1px solid ${C.border}`,
                              borderRadius: '6px', px: '6px', py: '3px', outline: 'none',
                              color: C.text, fontFamily: 'inherit',
                              '&:hover': { background: 'rgba(255,255,255,0.09)' },
                              '&:focus': { borderColor: C.primary, background: 'rgba(255,255,255,0.09)' },
                              '&::placeholder': { color: C.muted, opacity: 0.5 },
                              '&::-webkit-inner-spin-button, &::-webkit-outer-spin-button': { WebkitAppearance: 'none', margin: 0 },
                              MozAppearance: 'textfield',
                            }}
                          />
                        )}
                      </Box>
                    ))}
                    <Box component="td" sx={computedCellSx}>{fmt(expTotal)} €</Box>
                  </Box>
                )
              })}
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  )
}

// ── Coaches Tab ───────────────────────────────────────────────
function CoachesTab({ t }) {
  const { lang, coachProfiles, setViewingCoach, setView } = useApp()
  const now = new Date()
  const [monthOffset, setMonthOffset] = useState(0)
  const [allBookings, setAllBookings] = useState([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    DB.getAllCompletedBookings().then(data => { setAllBookings(data || []); setLoaded(true) })
  }, [])

  const targetDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1)
  const targetYear = targetDate.getFullYear()
  const targetMonth = targetDate.getMonth()
  const todayIso = now.toISOString().slice(0, 10)

  const monthNames = lang === 'en'
    ? ['January','February','March','April','May','June','July','August','September','October','November','December']
    : ['Януари','Февруари','Март','Април','Май','Юни','Юли','Август','Септември','Октомври','Ноември','Декември']

  const coachStats = useMemo(() => {
    const counts = {}
    allBookings.forEach(b => {
      if (!b.booking_slots) return
      const d = new Date(b.booking_slots.slot_date + 'T00:00:00')
      // Only count past sessions (completed, not future)
      if (b.booking_slots.slot_date > todayIso) return
      if (d.getFullYear() === targetYear && d.getMonth() === targetMonth) {
        const name = b.booking_slots.coach_name || '—'
        counts[name] = (counts[name] || 0) + 1
      }
    })
    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
  }, [allBookings, targetYear, targetMonth, todayIso])

  return (
    <Box>
      {/* Month selector */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, mb: 2 }}>
        <IconButton size="small" onClick={() => setMonthOffset(m => m - 1)} sx={{ color: C.muted }}>
          <ChevronLeftIcon />
        </IconButton>
        <Typography sx={{ fontWeight: 800, fontSize: '15px', color: C.text, minWidth: 140, textAlign: 'center' }}>
          {monthNames[targetMonth]} {targetYear}
        </Typography>
        <IconButton size="small" onClick={() => setMonthOffset(m => Math.min(m + 1, 0))} disabled={monthOffset >= 0} sx={{ color: C.muted }}>
          <ChevronRightIcon />
        </IconButton>
      </Box>

      {!loaded && <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress size={24} sx={{ color: C.primary }} /></Box>}
      {loaded && <Paper sx={{ borderRadius: '16px', border: `1px solid ${C.border}`, overflow: 'hidden' }}>
        {coachStats.length === 0 ? (
          <Typography sx={{ color: C.muted, p: 3, textAlign: 'center' }}>{t('noDataLbl')}</Typography>
        ) : coachStats.map(({ name, count }, i) => (
          <Box key={name} onClick={() => {
            const cp = coachProfiles.find(c => c.name === name)
            if (cp) { setViewingCoach(name); setView('dashboard') }
          }} sx={{ display: 'flex', alignItems: 'center', gap: 1.5,
            px: 2, py: 1.5, cursor: 'pointer',
            borderBottom: `1px solid ${C.border}`, '&:last-child': { borderBottom: 'none' },
            '&:hover': { background: 'rgba(170,169,205,0.08)' } }}>
            <Typography sx={{ fontSize: '18px', fontWeight: 800, color: i === 0 ? C.purple : C.muted,
              minWidth: 28, fontFamily: "'MontBlanc', sans-serif" }}>
              #{i + 1}
            </Typography>
            <Box sx={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0,
              background: i === 0 ? C.primaryContainer : 'rgba(255,255,255,0.06)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '14px', fontWeight: 800, color: i === 0 ? C.purple : C.muted }}>
              {name.charAt(0).toUpperCase()}
            </Box>
            <Typography sx={{ flex: 1, fontWeight: 700, fontSize: '15px', color: C.text }}>{name}</Typography>
            <Box sx={{ textAlign: 'right' }}>
              <Typography sx={{ fontSize: '22px', fontWeight: 800,
                color: i === 0 ? C.purple : C.text,
                fontFamily: "'MontBlanc', sans-serif", lineHeight: 1 }}>
                {count}
              </Typography>
              <Typography sx={{ fontSize: '10px', color: C.muted, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                {t('sessionsLbl') || 'часове'}
              </Typography>
            </Box>
          </Box>
        ))}
      </Paper>}
    </Box>
  )
}

// ── Dashboard Tab ────────────────────────────────────────────
function DashboardTab({ t, lang, goTo }) {
  const { realClients, showSnackbar, setConfirmDelete, updateClientModules, setClientArchived, auth } = useApp()
  const { allPlans, loadAllPlans, activatePlan, extendPlan, adjustCredits, refundPlan } = useBooking()
  const [loaded,       setLoaded]       = useState(false)
  const [planDlg,      setPlanDlg]      = useState(null)
  const [broadcastDlg, setBroadcastDlg] = useState(null) // null | 'free' | { singleClient }
  const [showArchived, setShowArchived] = useState(false)
  const [freeSearch,   setFreeSearch]   = useState('') // filter freemium list by name/email

  useEffect(() => {
    loadAllPlans().then(() => setLoaded(true))
  }, [])

  function getActivePlan(clientId) {
    return allPlans.find(p => p.client_id === clientId && p.status === 'active') || null
  }

  // ── Lead helpers ──────────────────────────────────────────
  function computeLastActive(c) {
    const dates = [
      ...(c.meals      || []).map(m => m.date),
      ...(c.weightLogs || []).map(w => w.date),
      ...(c.stepsLogs  || []).map(s => s.date),
      ...(c.workouts   || []).map(w => w.date),
    ].filter(Boolean)
    if (!dates.length) return null
    return dates.sort((a, b) => parseDate(b) - parseDate(a))[0]
  }

  const todayMs = Date.now()
  function scoreLead(c) {
    const last = computeLastActive(c)
    if (!last) return 'cold'
    const days = Math.round((todayMs - parseDate(last)) / 86400000)
    if (days <= 7)  return 'hot'
    if (days <= 30) return 'warm'
    return 'cold'
  }

  function daysSinceReg(c) {
    if (!c.created_at) return null
    return Math.round((todayMs - new Date(c.created_at).getTime()) / 86400000)
  }

  async function handleAddPlan(client) {
    // Only open the dialog. Studio modules are granted by activatePlan when the
    // plan is actually saved — writing them here first stranded the client
    // (no plan, not a new registration) whenever the dialog was closed.
    setPlanDlg({ client, plan: null })
  }
  async function handleActivate(clientId, planType, from, startCredits, validTo) {
    const res = await activatePlan(clientId, planType, from, startCredits, validTo)
    if (res?.error) { showSnackbar(t('errGeneric') + ': ' + res.error); return res }
    showSnackbar(t('planActivatedMsg'))
    return { ok: true }
  }
  async function handleExtend(planId, date) {
    const res = await extendPlan(planId, date)
    if (res?.error) { showSnackbar(t('errGeneric') + ': ' + res.error); return res }
    showSnackbar(t('planExtendedMsg'))
    return { ok: true }
  }
  async function handleAdjust(planId, credits) {
    const res = await adjustCredits(planId, credits)
    if (res?.error) { showSnackbar(t('errGeneric') + ': ' + res.error); return res }
    showSnackbar(t('creditsAdjustedMsg'))
    return { ok: true }
  }
  async function handleRefund(planId, amount, reason) {
    const res = await refundPlan(planId, amount, reason)
    if (res?.error) { showSnackbar(t('errGeneric') + ': ' + res.error); return res }
    showSnackbar(t('refundedMsg') || 'Възстановено')
    return { ok: true }
  }

  const isFreeReg  = c => {
    const mods = c.modules || []
    return mods.length > 0 &&
      !mods.includes('studio_access') && !mods.includes('program_access') && !mods.includes('booking_access') &&
      !getActivePlan(c.id)
  }
  // True if the client ever had a row in client_plans — used to distinguish
  // a former studio client (whose modules were reset to FREE_MODULES on plan
  // expiry) from a genuinely new registration that has never paid.
  const hasAnyPlanHistory = c => allPlans.some(p => p.client_id === c.id)

  const active     = realClients.filter(c => !c.is_archived)
  const archived   = realClients.filter(c => c.is_archived)

  // New registrations: never had a plan and either no modules or only free
  // tracking modules (the free.html landing flow). Former studio clients
  // whose plan expired go to `pending` even though their modules look "free".
  const newRegs    = active.filter(c =>
    !hasAnyPlanHistory(c) && (!(c.modules || []).length || isFreeReg(c))
  )
  const leads      = newRegs.filter(isFreeReg) // free registered users only (not empty-module ghosts)
  const freeQ        = freeSearch.trim().toLowerCase()
  const newRegsShown = freeQ
    ? newRegs.filter(c =>
        (c.name  || '').toLowerCase().includes(freeQ) ||
        (c.email || '').toLowerCase().includes(freeQ))
    : newRegs
  const expiring   = active.filter(c => {
    const p = getActivePlan(c.id)
    if (!p) return false
    const d = daysUntilExpiry(p)
    return d !== null && d >= 0 && d <= 7
  })
  const lowCred    = active.filter(c => {
    const p = getActivePlan(c.id)
    if (!p || p.plan_type === 'unlimited') return false
    return creditsRemaining(p) <= 2
  })

  async function handleArchive(client, archive) {
    try {
      await setClientArchived(client.id, archive)
      showSnackbar(archive
        ? (lang === 'en' ? 'Client archived' : 'Клиентът е архивиран')
        : (lang === 'en' ? 'Client unarchived' : 'Клиентът е възстановен'))
    } catch (e) {
      showSnackbar(t('errGeneric') + ': ' + (e?.message || 'archive failed'))
    }
  }

  return (
    <Box>
      {/* Summary cards */}
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mb: 3 }}>
        {newRegs.length > 0 && <StatCard icon={PersonAddIcon} label={t('newRegistrations')} value={newRegs.length} color="#60A5FA" onClick={() => goTo('clients', 'clients')} />}
        <StatCard icon={WarningAmberIcon} label={t('expiringCard')} value={expiring.length}  color="#FB923C" onClick={() => goTo('clients', 'clients')} />
        <StatCard icon={CreditCardIcon}   label={t('lowCredCard')}  value={lowCred.length}   color="#FBBF24" onClick={() => goTo('clients', 'clients')} />
      </Box>

      {/* New registrations */}
      {newRegs.length > 0 && (
        <>
          <Typography sx={{ fontWeight: 700, fontSize: '14px', color: '#60A5FA', mb: 1 }}>
            {t('newRegistrations')} ({newRegs.length})
          </Typography>
          {newRegs.length > 5 && (
            <TextField
              fullWidth size="small"
              placeholder={t('searchFreePh')}
              value={freeSearch}
              onChange={e => setFreeSearch(e.target.value)}
              sx={{ mb: 1.5,
                '& .MuiInputBase-input': { fontSize: '13px', py: '8px' },
                '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border },
              }}
            />
          )}
          <Paper sx={{ borderRadius: '14px', border: '1px solid rgba(96,165,250,0.25)', mb: 2, overflow: 'hidden' }}>
            {newRegsShown.length === 0 && (
              <Typography sx={{ px: 2, py: 1.5, fontSize: '13px', color: C.muted }}>
                {t('noResults')}
              </Typography>
            )}
            {newRegsShown.map(c => (
              <Box key={c.id} sx={{ px: 2, py: 1, display: 'flex', alignItems: 'center', gap: 1.5,
                borderBottom: `1px solid ${C.border}`, '&:last-child': { borderBottom: 'none' } }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '14px', color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</Typography>
                  {c.email && c.email !== c.name && (
                    <Typography sx={{ fontSize: '12px', color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.email}</Typography>
                  )}
                </Box>
                <Button size="small" variant="contained" onClick={() => handleAddPlan(c)}
                  sx={{ fontSize: '11px', minHeight: 0, py: 0.5, px: 1.5 }}>
                  {lang === 'en' ? '+ Add plan' : '+ Добави план'}
                </Button>
                <Tooltip title={t('deleteClientBtn')} arrow>
                  <IconButton size="small" onClick={() => setConfirmDelete({ id: c.id, name: c.name })}
                    sx={{ color: C.muted, '&:hover': { color: '#F87171' } }}>
                    <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              </Box>
            ))}
          </Paper>
        </>
      )}

      {/* Archived list — collapsed by default, expandable */}
      {archived.length > 0 && (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, cursor: 'pointer' }}
            onClick={() => setShowArchived(v => !v)}>
            <Typography sx={{ fontWeight: 700, fontSize: '14px', color: C.muted, flex: 1 }}>
              {lang === 'en' ? 'Archived' : 'Архивирани'} ({archived.length})
            </Typography>
            <Typography sx={{ fontSize: '11px', color: C.muted }}>
              {showArchived ? (lang === 'en' ? 'Hide' : 'Скрий') : (lang === 'en' ? 'Show' : 'Покажи')}
            </Typography>
          </Box>
          {showArchived && (
            <Paper sx={{ borderRadius: '14px', border: `1px solid ${C.border}`, mb: 2, overflow: 'hidden', opacity: 0.85 }}>
              {archived.map(c => (
                <Box key={c.id} sx={{ px: 2, py: 1, display: 'flex', alignItems: 'center', gap: 1.5,
                  borderBottom: `1px solid ${C.border}`, '&:last-child': { borderBottom: 'none' } }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '14px', color: C.muted, flex: 1 }}>{c.name}</Typography>
                  <Tooltip title={lang === 'en' ? 'Restore' : 'Възстанови'} arrow>
                    <IconButton size="small" onClick={() => handleArchive(c, false)}
                      sx={{ color: C.muted, '&:hover': { color: '#c4e9bf' } }}>
                      <UnarchiveOutlinedIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={t('deleteClientBtn')} arrow>
                    <IconButton size="small" onClick={() => setConfirmDelete({ id: c.id, name: c.name })}
                      sx={{ color: C.muted, '&:hover': { color: '#F87171' } }}>
                      <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              ))}
            </Paper>
          )}
        </>
      )}

      {/* Expiring plans */}
      {expiring.length > 0 && (
        <>
          <Typography sx={{ fontWeight: 700, fontSize: '14px', color: '#FB923C', mb: 1 }}>
            {t('expiringPlans')}
          </Typography>
          <Paper sx={{ borderRadius: '14px', border: `1px solid rgba(251,146,60,0.25)`, mb: 2, overflow: 'hidden' }}>
            {expiring.map(c => {
              const p = getActivePlan(c.id)
              const d = daysUntilExpiry(p)
              return (
                <Box key={c.id} sx={{ px: 2, py: 1, display: 'flex', alignItems: 'center', gap: 1.5,
                  borderBottom: `1px solid ${C.border}`, '&:last-child': { borderBottom: 'none' } }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '14px', color: C.text, flex: 1 }}>{c.name}</Typography>
                  <Typography sx={{ fontSize: '11px', color: '#FB923C' }}>{d}д</Typography>
                  <Tooltip title={t('deleteClientBtn')} arrow>
                    <IconButton size="small" onClick={() => setConfirmDelete({ id: c.id, name: c.name })}
                      sx={{ color: C.muted, '&:hover': { color: '#F87171' } }}>
                      <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              )
            })}
          </Paper>
        </>
      )}

      {/* Leads section */}
      {leads.length > 0 && (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
            <LocalFireDepartmentIcon sx={{ fontSize: 16, color: '#FBBF24' }} />
            <Typography sx={{ fontWeight: 700, fontSize: '14px', color: '#FBBF24', flex: 1 }}>
              {t('leadsTitle')} ({leads.length})
            </Typography>
            <Tooltip title={t('broadcastBtn')} arrow>
              <IconButton size="small" onClick={() => setBroadcastDlg('free')}
                sx={{ color: '#60A5FA', border: '1px solid rgba(96,165,250,0.3)', borderRadius: '8px',
                  '&:hover': { background: 'rgba(96,165,250,0.1)' } }}>
                <EmailIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          </Box>
          <Paper sx={{ borderRadius: '14px', border: '1px solid rgba(251,191,36,0.2)', mb: 2, overflow: 'hidden' }}>
            {leads.map(c => {
              const score   = scoreLead(c)
              const lastAct = computeLastActive(c)
              const dReg    = daysSinceReg(c)
              const scoreColor = score === 'hot' ? '#c4e9bf' : score === 'warm' ? '#FBBF24' : 'rgba(255,255,255,0.3)'
              const scoreLabel = score === 'hot' ? t('leadsHot') : score === 'warm' ? t('leadsWarm') : t('leadsCold')
              return (
                <Box key={c.id} sx={{ px: 2, py: 1.25, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap',
                  borderBottom: `1px solid ${C.border}`, '&:last-child': { borderBottom: 'none' } }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '13px', color: C.text, flex: 1, minWidth: 80 }}>{c.name}</Typography>
                  <Chip label={scoreLabel} size="small" sx={{
                    height: '18px', fontSize: '10px', fontWeight: 700,
                    background: `${scoreColor}22`, color: scoreColor, border: `1px solid ${scoreColor}44`,
                  }} />
                  {lastAct && (
                    <Typography sx={{ fontSize: '11px', color: C.muted, display: { xs: 'none', sm: 'block' } }}>
                      {lastAct}
                    </Typography>
                  )}
                  {dReg !== null && (
                    <Typography sx={{ fontSize: '11px', color: C.muted }}>
                      {dReg}{'\u00A0'}{t('leadsDaySince')}
                    </Typography>
                  )}
                  <Tooltip title={t('sendOfferBtn')} arrow>
                    <IconButton size="small" onClick={() => setBroadcastDlg({ singleClient: c })}
                      sx={{ color: '#60A5FA', '&:hover': { color: '#93C5FD' } }}>
                      <EmailIcon sx={{ fontSize: 15 }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              )
            })}
          </Paper>
        </>
      )}

      {planDlg && (
        <PlanDialog open={!!planDlg} onClose={() => setPlanDlg(null)}
          onActivate={handleActivate} onExtend={handleExtend}
          onAdjust={handleAdjust}
          onRefund={handleRefund}
          onMarkPaid={(plan) => markPlanPaidShared(plan, planDlg.client, auth, loadAllPlans, showSnackbar, t)}
          client={planDlg.client} plan={planDlg.plan} t={t} />
      )}

      {broadcastDlg && (
        <BroadcastDialog
          open
          onClose={() => setBroadcastDlg(null)}
          clients={realClients}
          allPlans={allPlans}
          t={t}
          singleClient={broadcastDlg?.singleClient || null}
        />
      )}
    </Box>
  )
}

// ── Orders Tab (Online purchases) ────────────────────────────
function OrdersTab({ t }) {
  const { realClients } = useApp()
  const [orders,  setOrders]  = useState([])
  const [loaded,  setLoaded]  = useState(false)
  const [month,   setMonth]   = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })

  useEffect(() => {
    DB.selectAll('program_purchases').then(rows => {
      setOrders(rows || [])
      setLoaded(true)
    }).catch(() => setLoaded(true))
  }, [])

  const monthStart = `${month}-01`
  const nextMonth = (() => {
    const [y, m] = month.split('-').map(Number)
    return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
  })()

  const filtered = orders.filter(o => {
    const d = (o.created_at || '').slice(0, 10)
    return d >= monthStart && d < nextMonth
  })

  const totalRev = filtered.filter(o => o.status === 'paid' || o.status === 'complete' || o.status === 'succeeded')
    .reduce((s, o) => s + (Number(o.amount_total || o.amount || 0) / 100), 0)

  const prevMonthFn = () => {
    const [y, m] = month.split('-').map(Number)
    setMonth(m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`)
  }
  const nextMonthFn = () => {
    const [y, m] = month.split('-').map(Number)
    setMonth(m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`)
  }

  const MONTH_NAMES_BG = ['', 'Януари', 'Февруари', 'Март', 'Април', 'Май', 'Юни', 'Юли', 'Август', 'Септември', 'Октомври', 'Ноември', 'Декември']
  const [y, m] = month.split('-').map(Number)
  const monthLabel = `${MONTH_NAMES_BG[m]} ${y}`

  function statusChip(status) {
    const isPaid = status === 'paid' || status === 'complete' || status === 'succeeded'
    const color = isPaid ? '#c4e9bf' : status === 'pending' ? '#FBBF24' : '#F87171'
    const label = isPaid ? t('orderStatusPaid') : status === 'pending' ? t('orderStatusPending') : t('orderStatusFailed')
    return (
      <Chip label={label} size="small" sx={{
        height: '20px', fontSize: '10px', fontWeight: 700,
        background: `${color}22`, color,
        border: `1px solid ${color}44`,
      }} />
    )
  }

  return (
    <Box>
      {/* Month nav */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, mb: 2.5 }}>
        <IconButton size="small" onClick={prevMonthFn} sx={{ color: 'rgba(255,255,255,0.4)' }}>
          <Typography sx={{ fontSize: '18px', fontWeight: 800 }}>‹</Typography>
        </IconButton>
        <Typography sx={{ fontSize: '16px', fontWeight: 800, color: '#e0e0e0', minWidth: '160px', textAlign: 'center' }}>
          {monthLabel}
        </Typography>
        <IconButton size="small" onClick={nextMonthFn} sx={{ color: 'rgba(255,255,255,0.4)' }}>
          <Typography sx={{ fontSize: '18px', fontWeight: 800 }}>›</Typography>
        </IconButton>
      </Box>

      {/* Summary */}
      <Paper sx={{ p: 2, borderRadius: '14px', border: '1px solid rgba(196,233,191,0.2)',
        background: 'rgba(196,233,191,0.04)', mb: 2.5, display: 'flex', alignItems: 'center', gap: 2 }}>
        <Typography sx={{ fontSize: '11px', color: 'rgba(255,255,255,0.5)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', flex: 1 }}>
          {t('onlineRevenueLbl')} · {filtered.length} поръчки
        </Typography>
        <Typography sx={{ fontSize: '24px', fontWeight: 800, color: '#c4e9bf', fontFamily: "'MontBlanc', sans-serif" }}>
          {totalRev.toFixed(0)} <Typography component="span" sx={{ fontSize: '14px', fontWeight: 600, color: '#c4e9bf' }}>€</Typography>
        </Typography>
      </Paper>

      {!loaded ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress size={24} sx={{ color: '#c4e9bf' }} />
        </Box>
      ) : filtered.length === 0 ? (
        <Typography sx={{ color: 'rgba(255,255,255,0.4)', textAlign: 'center', py: 3 }}>{t('noOrders')}</Typography>
      ) : (
        <Paper sx={{ borderRadius: '14px', border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
          {filtered
            .slice()
            .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
            .map((o, idx) => {
              const client = realClients.find(c => c.id === o.client_id)
              const amount = (Number(o.amount_total || o.amount || 0) / 100).toFixed(0)
              const date   = (o.created_at || '').slice(0, 10)
              return (
                <Box key={o.id || idx} sx={{
                  px: 2, py: 1.25, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap',
                  borderBottom: '1px solid rgba(255,255,255,0.06)', '&:last-child': { borderBottom: 'none' },
                }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '13px', color: '#e0e0e0', flex: 1, minWidth: 100 }}>
                    {client?.name || o.client_name || '-'}
                  </Typography>
                  <Typography sx={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)', flex: 2, minWidth: 120 }}>
                    {o.program_title || o.product_name || '-'}
                  </Typography>
                  <Typography sx={{ fontSize: '13px', fontWeight: 700, color: '#c4e9bf', minWidth: 60, textAlign: 'right' }}>
                    {amount} €
                  </Typography>
                  <Typography sx={{ fontSize: '11px', color: 'rgba(255,255,255,0.35)', minWidth: 80 }}>
                    {date}
                  </Typography>
                  {statusChip(o.status)}
                </Box>
              )
            })}
        </Paper>
      )}
    </Box>
  )
}

// ── Online Clients Tab ───────────────────────────────────────
// Unified view of online program customers: revenue stats + per-client status,
// week progress, coach, refund/dispute markers. Pulls from program_purchases
// joined with clients in-memory (no need for an extra DB view).
function OnlineClientsTab({ t }) {
  const { realClients, coaches } = useApp()
  const [purchases, setPurchases] = useState([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    DB.selectAll('program_purchases').then(rows => {
      setPurchases(rows || [])
      setLoaded(true)
    }).catch(() => setLoaded(true))
  }, [])

  // Real (non-test) purchases: > 0 cents and Stripe session id (not test_manual_*)
  const real = purchases.filter(p => Number(p.amount_cents || 0) > 0 && !(p.stripe_session_id || '').startsWith('test_'))

  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

  // Refund / dispute = the customer doesn't owe us anything anymore. Excluding
  // those statuses gives "net" revenue numbers — refunded €98 should NOT show
  // as €98 income.
  const NET_STATUSES = new Set(['active', 'expired'])
  const eur = (p) => Number(p.amount_cents || 0) / 100
  const inThisMonth = (p) => p.purchased_at && new Date(p.purchased_at) >= monthStart
  const refundedThisMonth = (p) => p.refunded_at && new Date(p.refunded_at) >= monthStart

  const stats = {
    total: real.length,
    active: real.filter(p => p.status === 'active').length,
    refunded: real.filter(p => p.status === 'refunded').length,
    disputed: real.filter(p => p.status === 'disputed').length,
    thisMonth: real.filter(inThisMonth).length,

    // Net all-time = collected purchases minus what was refunded
    revenueAll: real.filter(p => NET_STATUSES.has(p.status)).reduce((s, p) => s + eur(p), 0),

    // Active = expected ongoing revenue (only active program subscriptions)
    revenueActive: real.filter(p => p.status === 'active').reduce((s, p) => s + eur(p), 0),

    // Net for the month = money received this month MINUS money refunded this
    // month. Include the gross of every purchase made this month regardless of
    // its current status — otherwise a same-month sale + refund double-subtracts.
    revenueMonth:
      real.filter(inThisMonth).reduce((s, p) => s + eur(p), 0)
      - real.filter(refundedThisMonth).reduce((s, p) => s + eur(p), 0),

    refundedAmount: real.filter(p => p.status === 'refunded').reduce((s, p) => s + eur(p), 0),
  }

  const PROGRAM_WEEKS = 8
  function weekOf(purchasedAt) {
    if (!purchasedAt) return null
    const start = new Date(purchasedAt)
    const days = Math.floor((now - start) / (24 * 3600 * 1000))
    return Math.min(PROGRAM_WEEKS, Math.max(1, Math.floor(days / 7) + 1))
  }

  function statusChip(p) {
    const map = {
      active:    { bg: '#c4e9bf', label: 'Активна' },
      refunded:  { bg: '#FBBF24', label: 'Възстановена' },
      disputed:  { bg: '#F87171', label: 'Спорна' },
      needs_coach: { bg: '#FBBF24', label: 'Без треньор' },
      expired:   { bg: 'rgba(255,255,255,0.5)', label: 'Изтекла' },
    }
    const m = map[p.status] || { bg: 'rgba(255,255,255,0.5)', label: p.status || '?' }
    return (
      <Chip label={m.label} size="small" sx={{
        height: '20px', fontSize: '10px', fontWeight: 700,
        background: `${m.bg}22`, color: m.bg, border: `1px solid ${m.bg}44`,
      }} />
    )
  }

  // Sort: active first, newest first
  const sorted = real.slice().sort((a, b) => {
    if (a.status === 'active' && b.status !== 'active') return -1
    if (b.status === 'active' && a.status !== 'active') return 1
    return (b.purchased_at || '').localeCompare(a.purchased_at || '')
  })

  const StatCard = ({ label, value, suffix, color = '#c4e9bf' }) => (
    <Paper sx={{
      p: 1.75, borderRadius: '14px', border: `1px solid ${color}33`,
      background: `${color}08`, flex: 1, minWidth: 130,
    }}>
      <Typography sx={{
        fontSize: '10px', color: 'rgba(255,255,255,0.5)', fontWeight: 700,
        textTransform: 'uppercase', letterSpacing: '0.6px', mb: 0.5,
      }}>{label}</Typography>
      <Typography sx={{
        fontSize: '22px', fontWeight: 800, color, fontFamily: "'MontBlanc', sans-serif",
      }}>
        {value}
        {suffix && <Typography component="span" sx={{ fontSize: '12px', fontWeight: 600, ml: 0.5 }}>{suffix}</Typography>}
      </Typography>
    </Paper>
  )

  return (
    <Box>
      {/* Stats */}
      <Box sx={{ display: 'flex', gap: 1.25, mb: 1.25, flexWrap: 'wrap' }}>
        <StatCard label="Активни сега" value={stats.active} />
        <StatCard label="Този месец" value={stats.thisMonth} />
        <StatCard label="Общо покупки" value={stats.total} color="#a5b4fc" />
        {stats.refunded > 0 && <StatCard label="Възстановени" value={stats.refunded} color="#FBBF24" />}
      </Box>
      <Box sx={{ display: 'flex', gap: 1.25, mb: 2.5, flexWrap: 'wrap' }}>
        <StatCard label="Активен приход" value={stats.revenueActive.toFixed(0)} suffix="€" />
        <StatCard label="Този месец" value={stats.revenueMonth.toFixed(0)} suffix="€" />
        <StatCard label="Общо приход" value={stats.revenueAll.toFixed(0)} suffix="€" color="#a5b4fc" />
        {stats.refundedAmount > 0 && <StatCard label="Възстановена сума" value={stats.refundedAmount.toFixed(0)} suffix="€" color="#FBBF24" />}
      </Box>

      {/* Client list */}
      {!loaded ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress size={24} sx={{ color: '#c4e9bf' }} />
        </Box>
      ) : sorted.length === 0 ? (
        <Paper sx={{ p: 4, borderRadius: '14px', textAlign: 'center', border: '1px solid rgba(255,255,255,0.08)' }}>
          <Typography sx={{ color: 'rgba(255,255,255,0.5)', fontSize: '14px' }}>
            Все още няма online покупки. Първите ще се появят тук.
          </Typography>
        </Paper>
      ) : (
        <Paper sx={{ borderRadius: '14px', border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
          {sorted.map((p, idx) => {
            const client = realClients.find(c => c.id === p.client_id)
            const coach = coaches.find(c => c.id === p.assigned_coach_id || c.id === client?.assignedCoachId)
            const week = p.status === 'active' ? weekOf(p.purchased_at) : null
            const amount = (Number(p.amount_cents || 0) / 100).toFixed(0)
            const date = (p.purchased_at || '').slice(0, 10)
            return (
              <Box key={p.id || idx} sx={{
                px: 2, py: 1.5, borderBottom: '1px solid rgba(255,255,255,0.06)',
                '&:last-child': { borderBottom: 'none' },
                display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap',
              }}>
                <Box sx={{ flex: 1, minWidth: 140 }}>
                  <Typography sx={{ fontWeight: 700, fontSize: '14px', color: '#e0e0e0' }}>
                    {client?.name || '— изтрит клиент —'}
                  </Typography>
                  <Typography sx={{ fontSize: '11px', color: 'rgba(255,255,255,0.45)' }}>
                    {client?.email || '—'}
                  </Typography>
                </Box>
                {coach && (
                  <Chip label={coach.name} size="small" sx={{
                    height: '20px', fontSize: '10px', fontWeight: 700,
                    background: 'rgba(165,180,252,0.15)', color: '#a5b4fc',
                  }} />
                )}
                {week && (
                  <Typography sx={{ fontSize: '11px', color: '#c4e9bf', fontWeight: 700, minWidth: 60 }}>
                    седм. {week}/{PROGRAM_WEEKS}
                  </Typography>
                )}
                <Typography sx={{ fontSize: '13px', fontWeight: 700, color: '#c4e9bf', minWidth: 50, textAlign: 'right' }}>
                  {amount} €
                </Typography>
                <Typography sx={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', minWidth: 80 }}>
                  {date}
                </Typography>
                {statusChip(p)}
              </Box>
            )
          })}
        </Paper>
      )}
    </Box>
  )
}

// ── Online Access Tab ────────────────────────────────────────
// Lists EVERY client currently holding online-app access (an ACTIVE
// program_purchases row) — including admin-granted test access (test_manual_*),
// which the revenue-focused OnlineClientsTab intentionally hides. Lets the
// admin see + revoke who can reach the online SYNRG Method dashboard.
function OnlineAccessTab() {
  const { realClients, coaches, showSnackbar, updateClientModules } = useApp()
  const [rows, setRows] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [busyId, setBusyId] = useState(null)

  function load() {
    setLoaded(false)
    DB.selectAll('program_purchases', '&status=eq.active')
      .then(r => { setRows(r || []); setLoaded(true) })
      .catch(() => setLoaded(true))
  }
  useEffect(() => { load() }, [])

  async function revoke(p) {
    const client = realClients.find(c => c.id === p.client_id)
    if (!window.confirm(`Премахни онлайн достъпа на ${client?.name || 'клиента'}?`)) return
    setBusyId(p.id)
    try {
      const SB_URL = import.meta.env.VITE_SUPABASE_URL
      const TEST_ACCESS_SECRET = 'c1f9eb83144b372ff116a6e3a139ca9e1ccbef27f127827a'
      const res = await fetch(`${SB_URL}/functions/v1/grant-test-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: p.client_id, action: 'revoke', admin_secret: TEST_ACCESS_SECRET }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`)
      // Drop to freemium unless an active studio plan should keep their modules.
      const plan = await DB.getClientActivePlan(p.client_id)
      if (!plan) await updateClientModules(p.client_id, [...FREE_MODULES])
      await DB.update('clients', p.client_id, { account_type: null })
      showSnackbar('Онлайн достъпът е премахнат')
      load()
    } catch (e) {
      showSnackbar('Грешка: ' + (e?.message || 'revoke failed'))
    } finally { setBusyId(null) }
  }

  const sorted = rows.slice().sort((a, b) => (b.purchased_at || '').localeCompare(a.purchased_at || ''))
  const PROGRAM_WEEKS = 8
  const weekOf = (d) => {
    if (!d) return null
    const days = Math.floor((Date.now() - new Date(d).getTime()) / (24 * 3600 * 1000))
    return Math.min(PROGRAM_WEEKS, Math.max(1, Math.floor(days / 7) + 1))
  }

  return (
    <Box>
      <Typography sx={{ fontSize: '12px', color: C.muted, mb: 1.5 }}>
        Всички с активен достъп до онлайн приложението ({sorted.length}). „ТЕСТ" = ръчно даден достъп без плащане.
      </Typography>
      {!loaded ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress size={24} sx={{ color: '#c4e9bf' }} />
        </Box>
      ) : sorted.length === 0 ? (
        <Paper sx={{ p: 4, borderRadius: '14px', textAlign: 'center', border: '1px solid rgba(255,255,255,0.08)' }}>
          <Typography sx={{ color: C.muted, fontSize: '14px' }}>Никой няма онлайн достъп още.</Typography>
        </Paper>
      ) : (
        <Paper sx={{ borderRadius: '14px', border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
          {sorted.map((p, idx) => {
            const client = realClients.find(c => c.id === p.client_id)
            const coach = coaches.find(c => c.id === client?.assigned_coach_id)
            const isTest = (p.stripe_session_id || '').startsWith('test_')
            const week = weekOf(p.purchased_at)
            return (
              <Box key={p.id || idx} sx={{
                px: 2, py: 1.5, borderBottom: '1px solid rgba(255,255,255,0.06)',
                '&:last-child': { borderBottom: 'none' },
                display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap',
              }}>
                <Box sx={{ flex: 1, minWidth: 140 }}>
                  <Typography sx={{ fontWeight: 700, fontSize: '14px', color: '#e0e0e0' }}>
                    {client?.name || '— изтрит клиент —'}
                  </Typography>
                  <Typography sx={{ fontSize: '11px', color: 'rgba(255,255,255,0.45)' }}>
                    {client?.email || '—'}
                  </Typography>
                </Box>
                {coach && (
                  <Chip label={coach.name} size="small" sx={{
                    height: '20px', fontSize: '10px', fontWeight: 700,
                    background: 'rgba(165,180,252,0.15)', color: '#a5b4fc',
                  }} />
                )}
                {week && (
                  <Typography sx={{ fontSize: '11px', color: '#c4e9bf', fontWeight: 700, minWidth: 60 }}>
                    седм. {week}/{PROGRAM_WEEKS}
                  </Typography>
                )}
                <Chip label={isTest ? 'ТЕСТ' : 'ПЛАТЕН'} size="small" sx={{
                  height: '20px', fontSize: '10px', fontWeight: 700,
                  background: isTest ? 'rgba(251,191,36,0.15)' : 'rgba(196,233,191,0.15)',
                  color: isTest ? '#FBBF24' : '#c4e9bf',
                  border: `1px solid ${isTest ? '#FBBF2444' : '#c4e9bf44'}`,
                }} />
                <button
                  onClick={() => revoke(p)}
                  disabled={busyId === p.id}
                  style={{
                    background: 'rgba(248,113,113,0.12)', border: '1px solid rgba(248,113,113,0.4)',
                    color: '#F87171', padding: '4px 10px', borderRadius: 8, fontSize: 11, fontWeight: 700,
                    cursor: busyId === p.id ? 'default' : 'pointer', opacity: busyId === p.id ? 0.5 : 1,
                  }}
                >
                  {busyId === p.id ? '...' : 'Премахни'}
                </button>
              </Box>
            )
          })}
        </Paper>
      )}
    </Box>
  )
}

// ── Challenge Signups Tab (7-day challenge cohorts) ──────────
function ChallengeTab() {
  const [cohorts, setCohorts] = useState([])
  const [cohortId, setCohortId] = useState(null)
  const [rows, setRows] = useState([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    DB.selectAll('cohorts', '&order=start_date.desc')
      .then(cs => {
        const list = cs || []
        setCohorts(list)
        // default to the soonest upcoming cohort, else the most recent.
        const upcoming = list.filter(c => c.status === 'upcoming')
          .sort((a, b) => (a.start_date || '').localeCompare(b.start_date || ''))[0]
        setCohortId((upcoming || list[0])?.id || null)
      })
      .catch(() => setCohorts([]))
  }, [])

  useEffect(() => {
    if (!cohortId) { setRows([]); setLoaded(true); return }
    setLoaded(false)
    DB.selectAll('challenge_signups', `&cohort_id=eq.${cohortId}&order=created_at.desc`)
      .then(r => { setRows(r || []); setLoaded(true) })
      .catch(() => { setRows([]); setLoaded(true) })
  }, [cohortId])

  const fmtDate = (d) => {
    if (!d) return '—'
    const [y, m, day] = d.split('-')
    return `${day}.${m}.${y}`
  }
  const fmtDateTime = (ts) => {
    if (!ts) return '—'
    try {
      const dt = new Date(ts)
      return dt.toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    } catch { return ts }
  }

  return (
    <Box>
      <Typography sx={{ fontSize: '12px', color: C.muted, mb: 1.5 }}>
        Записвания за 7-дневното предизвикателство по кохорти. Записва се само през формата (топли потребители).
      </Typography>

      {/* Cohort picker */}
      <Box sx={{ display: 'flex', gap: 0.75, mb: 2, flexWrap: 'wrap' }}>
        {cohorts.map(c => {
          const active = c.id === cohortId
          return (
            <Box key={c.id} onClick={() => setCohortId(c.id)} sx={{
              px: 1.5, py: 0.5, borderRadius: '100px', cursor: 'pointer',
              fontSize: '12px', fontWeight: 700,
              background: active ? 'rgba(196,233,191,0.15)' : 'transparent',
              color: active ? '#c4e9bf' : C.muted,
              border: `1px solid ${active ? '#c4e9bf44' : 'rgba(255,255,255,0.1)'}`,
              transition: 'all 0.18s',
            }}>
              {fmtDate(c.start_date)}
              <span style={{ opacity: 0.6, marginLeft: 6, fontWeight: 600 }}>
                {c.status === 'upcoming' ? 'предстои' : c.status === 'active' ? 'активна' : 'минала'}
              </span>
            </Box>
          )
        })}
        {cohorts.length === 0 && (
          <Typography sx={{ fontSize: '12px', color: C.muted }}>Няма кохорти още.</Typography>
        )}
      </Box>

      {!loaded ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress size={24} sx={{ color: '#c4e9bf' }} />
        </Box>
      ) : rows.length === 0 ? (
        <Paper sx={{ p: 4, borderRadius: '14px', textAlign: 'center', border: '1px solid rgba(255,255,255,0.08)' }}>
          <Typography sx={{ color: C.muted, fontSize: '14px' }}>Няма записвания за тази кохорта.</Typography>
        </Paper>
      ) : (
        <>
          <Typography sx={{ fontSize: '12px', color: '#c4e9bf', fontWeight: 700, mb: 1 }}>
            {rows.length} записани
          </Typography>
          <Paper sx={{ borderRadius: '14px', border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
            {rows.map((r, idx) => (
              <Box key={r.id || idx} sx={{
                px: 2, py: 1.5, borderBottom: '1px solid rgba(255,255,255,0.06)',
                '&:last-child': { borderBottom: 'none' },
                display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap',
              }}>
                <Box sx={{ flex: 1, minWidth: 160 }}>
                  <Typography sx={{ fontWeight: 700, fontSize: '14px', color: '#e0e0e0' }}>{r.name}</Typography>
                  <Typography sx={{ fontSize: '11px', color: 'rgba(255,255,255,0.45)' }}>
                    {r.email}{r.phone ? ` · ${r.phone}` : ''}
                  </Typography>
                </Box>
                <Chip label={r.source === 'cold' ? 'НОВ' : 'ТОПЪЛ'} size="small" sx={{
                  height: '20px', fontSize: '10px', fontWeight: 700,
                  background: r.source === 'cold' ? 'rgba(201,196,240,0.15)' : 'rgba(196,233,191,0.15)',
                  color: r.source === 'cold' ? '#C9C4F0' : '#c4e9bf',
                  border: `1px solid ${r.source === 'cold' ? '#C9C4F044' : '#c4e9bf44'}`,
                }} />
                <Typography sx={{ fontSize: '11px', color: C.muted, minWidth: 90, textAlign: 'right' }}>
                  {fmtDateTime(r.created_at)}
                </Typography>
              </Box>
            ))}
          </Paper>
        </>
      )}
    </Box>
  )
}

// ── Admin SYNRG Method Tab ───────────────────────────────────
const SHOW_CONDITIONS = [
  { value: 'always',   labelBg: 'Винаги',                  labelEn: 'Always' },
  { value: 'steps',    labelBg: 'Малко крачки (low/medium)',labelEn: 'Low/medium steps' },
  { value: 'soda',     labelBg: 'Пие газирано',             labelEn: 'Drinks soda' },
  { value: 'packaged', labelBg: 'Яде пакетирано',           labelEn: 'Eats packaged food' },
  { value: 'fried',    labelBg: 'Яде пържено',              labelEn: 'Eats fried food' },
  { value: 'nuts',     labelBg: 'Яде ядки',                 labelEn: 'Eats nuts' },
  { value: 'alcohol',  labelBg: 'Пие алкохол',              labelEn: 'Drinks alcohol' },
]

function HabitDialog({ habit, onClose, onSave, lang }) {
  const isBg = lang !== 'en'
  const isNew = !habit?.id
  const [form, setForm] = useState({
    label_bg:      habit?.label_bg      || '',
    label_en:      habit?.label_en      || '',
    why_bg:        habit?.why_bg        || '',
    why_en:        habit?.why_en        || '',
    practical_bg:  (habit?.practical_bg || []).join('\n'),
    practical_en:  (habit?.practical_en || []).join('\n'),
    week:          habit?.week          || 1,
    show_condition:habit?.show_condition|| 'always',
    no_kcal:       habit?.no_kcal       || false,
    enabled:       habit?.enabled       !== false,
    habit_key:     habit?.habit_key     || '',
    sort_order:    habit?.sort_order    || 0,
  })
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }))

  function handleSave() {
    onSave({
      ...form,
      week:         Number(form.week),
      sort_order:   Number(form.sort_order),
      practical_bg: form.practical_bg.split('\n').map(s => s.trim()).filter(Boolean),
      practical_en: form.practical_en.split('\n').map(s => s.trim()).filter(Boolean),
    })
  }

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: { background: '#1e1e2e' } }}>
      <DialogTitle sx={{ fontWeight: 800, fontSize: '16px' }}>
        {isNew ? 'Нов навик' : 'Редактирай навик'}
      </DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '12px !important' }}>
        {isNew && (
          <TextField label="habit_key (уникален ID)" size="small" value={form.habit_key}
            onChange={e => set('habit_key', e.target.value)} />
        )}
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
          <FormControl size="small">
            <InputLabel>Седмица</InputLabel>
            <Select value={form.week} label="Седмица" onChange={e => set('week', e.target.value)}>
              {[1,2,3,4,5].map(w => <MenuItem key={w} value={w}>{w}</MenuItem>)}
            </Select>
          </FormControl>
          <FormControl size="small">
            <InputLabel>Показва се при</InputLabel>
            <Select value={form.show_condition} label="Показва се при" onChange={e => set('show_condition', e.target.value)}>
              {SHOW_CONDITIONS.map(c => <MenuItem key={c.value} value={c.value}>{isBg ? c.labelBg : c.labelEn}</MenuItem>)}
            </Select>
          </FormControl>
        </Box>
        <TextField label="Лейбъл BG" size="small" value={form.label_bg} onChange={e => set('label_bg', e.target.value)} />
        <TextField label="Лейбъл EN" size="small" value={form.label_en} onChange={e => set('label_en', e.target.value)} />
        <TextField label="Обяснение BG" size="small" multiline rows={4} value={form.why_bg} onChange={e => set('why_bg', e.target.value)}
          helperText="Използвай {weight} за тегло, {kcal_steps} за калории крачки" />
        <TextField label="Обяснение EN" size="small" multiline rows={4} value={form.why_en} onChange={e => set('why_en', e.target.value)} />
        <TextField label="Съвети BG (по един на ред)" size="small" multiline rows={3} value={form.practical_bg} onChange={e => set('practical_bg', e.target.value)} />
        <TextField label="Съвети EN (по един на ред)" size="small" multiline rows={3} value={form.practical_en} onChange={e => set('practical_en', e.target.value)} />
        <Box sx={{ display: 'flex', gap: 2 }}>
          <TextField label="Ред (sort_order)" size="small" type="number" value={form.sort_order}
            onChange={e => set('sort_order', e.target.value)} sx={{ width: 120 }} />
          <FormControlLabel control={<Checkbox checked={form.no_kcal} onChange={e => set('no_kcal', e.target.checked)} />} label="Без калориен блок" />
          <FormControlLabel control={<Checkbox checked={form.enabled} onChange={e => set('enabled', e.target.checked)} />} label="Активен" />
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Откажи</Button>
        <Button variant="contained" onClick={handleSave} disabled={!form.label_bg || (!isNew || form.habit_key)}>Запази</Button>
      </DialogActions>
    </Dialog>
  )
}

const GOAL_LABEL = { lose: 'Сваляне', maintain: 'Поддръжка', gain: 'Покачване' }
const STEPS_LABEL = { low: 'под 5 000', medium: '5–8 000', high: '8–12 000', very_high: 'над 12 000' }

function synrgWeek(startedAt) {
  if (!startedAt) return null
  const days = Math.floor((Date.now() - new Date(startedAt).getTime()) / 86400000)
  return Math.min(5, Math.floor(days / 7) + 1)
}

function AdminSynrgTab() {
  const { synrgHabits, setSynrgHabits, showSnackbar, lang, clients } = useApp()
  const [dlg,     setDlg]     = useState(null)
  const [delId,   setDelId]   = useState(null)
  const [section, setSection] = useState('clients') // 'clients' | 'habits'
  const isBg = lang !== 'en'

  const synrgClients = clients.filter(c => (c.modules || []).includes('synrg_method') && !c.is_coach)
  const active  = synrgClients.filter(c => c.synrgStartedAt)
  const pending = synrgClients.filter(c => !c.synrgStartedAt)

  async function handleSave(form) {
    try {
      if (dlg?.id) {
        await DB.update('synrg_habits', dlg.id, form)
        setSynrgHabits(prev => prev.map(h => h.id === dlg.id ? { ...h, ...form } : h).sort((a,b) => a.sort_order - b.sort_order))
      } else {
        const saved = await DB.insert('synrg_habits', form)
        setSynrgHabits(prev => [...prev, saved].sort((a,b) => a.sort_order - b.sort_order))
      }
      showSnackbar('Запазено')
      setDlg(null)
    } catch(e) { showSnackbar('Грешка: ' + e.message, 'error') }
  }

  async function handleDelete(id) {
    try {
      await DB.deleteById('synrg_habits', id)
      setSynrgHabits(prev => prev.filter(h => h.id !== id))
      showSnackbar('Изтрито')
      setDelId(null)
    } catch(e) { showSnackbar('Грешка: ' + e.message, 'error') }
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
        <Typography variant="h2">SYNRG Метод</Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button size="small" variant={section === 'clients' ? 'contained' : 'outlined'}
            onClick={() => setSection('clients')}
            sx={{ fontSize: '12px', ...(section === 'clients' ? { background: C.primary, color: '#0f1c11' } : { borderColor: C.border, color: C.muted }) }}>
            Клиенти ({active.length})
          </Button>
          <Button size="small" variant={section === 'habits' ? 'contained' : 'outlined'}
            onClick={() => setSection('habits')}
            sx={{ fontSize: '12px', ...(section === 'habits' ? { background: C.primary, color: '#0f1c11' } : { borderColor: C.border, color: C.muted }) }}>
            Навици
          </Button>
        </Box>
      </Box>

      {/* ── Clients overview ── */}
      {section === 'clients' && (
        <Box>
          {/* Active — filled quiz */}
          <Typography sx={{ fontSize: '11px', fontWeight: 800, letterSpacing: '1.5px', textTransform: 'uppercase', color: C.primary, mb: 1 }}>
            Попълнили анкетата — {active.length}
          </Typography>
          <Paper sx={{ overflow: 'hidden', mb: 3 }}>
            {active.length === 0 && (
              <Typography sx={{ p: 2, color: C.muted, fontSize: '13px' }}>Няма попълнили</Typography>
            )}
            {active.map((c, i) => {
              const week  = synrgWeek(c.synrgStartedAt)
              const quiz  = c.synrgQuiz || {}
              return (
                <Box key={c.id}>
                  <Box sx={{ px: 2, py: '12px', display: 'flex', alignItems: 'flex-start', gap: 2 }}>
                    {/* Avatar */}
                    <Box sx={{ width: 32, height: 32, borderRadius: '50%', background: C.primaryContainer,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '13px', fontWeight: 800, color: C.text, flexShrink: 0 }}>
                      {c.name.charAt(0).toUpperCase()}
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography sx={{ fontWeight: 700, fontSize: '14px' }}>{c.name}</Typography>
                        <Chip label={`Седмица ${week}`} size="small"
                          sx={{ fontSize: '10px', height: '18px', background: C.primaryContainer, color: C.text }} />
                        {quiz.goal && (
                          <Chip label={GOAL_LABEL[quiz.goal] || quiz.goal} size="small"
                            sx={{ fontSize: '10px', height: '18px', background: 'rgba(255,255,255,0.06)', color: C.muted }} />
                        )}
                      </Box>
                      <Box sx={{ display: 'flex', gap: 2, mt: 0.5, flexWrap: 'wrap' }}>
                        {quiz.weight && <Typography sx={{ fontSize: '12px', color: C.muted }}>{quiz.weight} кг</Typography>}
                        {quiz.height && <Typography sx={{ fontSize: '12px', color: C.muted }}>{quiz.height} см</Typography>}
                        {c.proteinTarget > 0 && <Typography sx={{ fontSize: '12px', color: C.muted }}>{c.proteinTarget}г протеин</Typography>}
                        {c.calorieTarget > 0 && <Typography sx={{ fontSize: '12px', color: C.muted }}>{c.calorieTarget} ккал</Typography>}
                        {quiz.steps && <Typography sx={{ fontSize: '12px', color: C.muted }}>Крачки: {STEPS_LABEL[quiz.steps] || quiz.steps}</Typography>}
                      </Box>
                      <Typography sx={{ fontSize: '11px', color: C.muted, mt: 0.25 }}>
                        Започнал: {c.synrgStartedAt}
                      </Typography>
                    </Box>
                  </Box>
                  {i < active.length - 1 && <Divider sx={{ borderColor: C.border, mx: 2 }} />}
                </Box>
              )
            })}
          </Paper>

          {/* Pending — have module but not filled */}
          {pending.length > 0 && (
            <>
              <Typography sx={{ fontSize: '11px', fontWeight: 800, letterSpacing: '1.5px', textTransform: 'uppercase', color: C.muted, mb: 1 }}>
                Не са попълнили анкетата — {pending.length}
              </Typography>
              <Paper sx={{ overflow: 'hidden' }}>
                {pending.map((c, i) => (
                  <Box key={c.id}>
                    <Box sx={{ px: 2, py: '10px', display: 'flex', alignItems: 'center', gap: 1.5 }}>
                      <Box sx={{ width: 28, height: 28, borderRadius: '50%', background: 'rgba(255,255,255,0.06)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: '12px', fontWeight: 800, color: C.muted }}>
                        {c.name.charAt(0).toUpperCase()}
                      </Box>
                      <Typography sx={{ fontSize: '13px', color: C.muted }}>{c.name}</Typography>
                    </Box>
                    {i < pending.length - 1 && <Divider sx={{ borderColor: C.border, mx: 2 }} />}
                  </Box>
                ))}
              </Paper>
            </>
          )}
        </Box>
      )}

      {/* ── Habits editor ── */}
      {section === 'habits' && (
        <Box>
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 2 }}>
            <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={() => setDlg({})}>
              Нов навик
            </Button>
          </Box>
      {[1, 2, 3, 4, 5].map(week => {
        const habits = synrgHabits.filter(h => h.week === week)
        return (
          <Box key={week} sx={{ mb: 3 }}>
            <Typography sx={{ fontSize: '11px', fontWeight: 800, letterSpacing: '1.5px', textTransform: 'uppercase', color: C.primary, mb: 1 }}>
              Седмица {week}
            </Typography>
            <Paper sx={{ overflow: 'hidden' }}>
              {habits.length === 0 && (
                <Typography sx={{ p: 2, color: C.muted, fontSize: '13px' }}>Няма навици</Typography>
              )}
              {habits.map((h, i) => (
                <Box key={h.id}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: '12px' }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 700, fontSize: '14px', color: h.enabled ? C.text : C.muted }}>
                        {isBg ? h.label_bg : h.label_en}
                      </Typography>
                      <Typography sx={{ fontSize: '11px', color: C.muted }}>
                        {SHOW_CONDITIONS.find(c => c.value === h.show_condition)?.[isBg ? 'labelBg' : 'labelEn']} · #sort {h.sort_order}
                        {!h.enabled && ' · '}
                        {!h.enabled && <span style={{ color: '#ff6b6b' }}>неактивен</span>}
                      </Typography>
                    </Box>
                    <IconButton size="small" onClick={() => setDlg(h)} sx={{ color: C.muted }}>
                      <EditIcon sx={{ fontSize: '16px' }} />
                    </IconButton>
                    <IconButton size="small" onClick={() => setDelId(h.id)} sx={{ color: C.danger }}>
                      <DeleteOutlineIcon sx={{ fontSize: '16px' }} />
                    </IconButton>
                  </Box>
                  {i < habits.length - 1 && <Divider sx={{ borderColor: C.border, mx: 2 }} />}
                </Box>
              ))}
            </Paper>
          </Box>
        )
      })}

      {dlg !== null && <HabitDialog habit={Object.keys(dlg).length ? dlg : null} lang={lang} onClose={() => setDlg(null)} onSave={handleSave} />}

      {delId && (
        <Dialog open onClose={() => setDelId(null)} PaperProps={{ sx: { background: '#1e1e2e' } }}>
          <DialogTitle>Изтрий навика?</DialogTitle>
          <DialogContent><Typography>Това действие е необратимо.</Typography></DialogContent>
          <DialogActions>
            <Button onClick={() => setDelId(null)}>Откажи</Button>
            <Button color="error" variant="contained" onClick={() => handleDelete(delId)}>Изтрий</Button>
          </DialogActions>
        </Dialog>
      )}
        </Box>
      )}
    </Box>
  )
}

// ── Main Admin Page ──────────────────────────────────────────
export default function Admin() {
  const { t, lang, auth } = useApp()
  const fullAdmin = isFullAdmin(auth)

  // ── 2-level navigation state ──────────────────────────────
  const [section,    setSection]    = useState('dashboard')
  const [clientSub,  setClientSub]  = useState('clients')
  const [financeSub, setFinanceSub] = useState('analytics')
  const [contentSub, setContentSub] = useState('programs')

  // Navigate from DashboardTab stat cards
  function goTo(sec, sub) {
    setSection(sec)
    if (sec === 'clients' && sub) setClientSub(sub)
    if (sec === 'finance' && sub) setFinanceSub(sub)
    if (sec === 'content' && sub) setContentSub(sub)
  }

  // ── Section definitions ───────────────────────────────────
  const SECTIONS = [
    { key: 'dashboard', label: t('adminDashboard')      || 'Табло' },
    { key: 'clients',   label: t('adminClientsSection') || 'Клиенти' },
    ...(fullAdmin ? [{ key: 'finance', label: t('adminFinanceSection') || 'Финанси' }] : []),
    { key: 'content',   label: t('adminContentSection') || 'Съдържание' },
  ]

  const SUB_TABS = {
    clients: [
      { key: 'clients',       label: t('clientsMgmt')     || 'Клиенти' },
      { key: 'subscriptions', label: t('subscriptionsTab')|| 'Абонаменти' },
      { key: 'attention',     label: t('attentionTab')    || 'Нужда от внимание' },
      { key: 'coaches',       label: t('coachesTab')      || 'Треньори' },
    ],
    finance: [
      { key: 'analytics', label: t('analyticsTab') || 'Аналитика' },
      { key: 'report',    label: t('reportTab')    || 'Отчет' },
      { key: 'expenses',  label: t('expensesTab')  || 'Разходи' },
      { key: 'orders',    label: t('ordersTab')    || 'Поръчки' },
    ],
    content: [
      { key: 'programs', label: t('adminPrograms') || 'Програми' },
      { key: 'synrg',    label: 'SYNRG' },
      { key: 'site',     label: t('siteTab')       || 'Сайт' },
    ],
  }

  const activeSub    = section === 'clients' ? clientSub  : section === 'finance' ? financeSub  : contentSub
  const setActiveSub = section === 'clients' ? setClientSub : section === 'finance' ? setFinanceSub : setContentSub

  return (
    <Box sx={{ maxWidth: 860, mx: 'auto' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2.5 }}>
        <AdminPanelSettingsIcon sx={{ fontSize: 24, color: C.purple }} />
        <Typography variant="h5" sx={{ fontWeight: 800, color: C.text }}>
          {t('adminTitle')}
        </Typography>
      </Box>

      {/* Main section nav */}
      <Box sx={{ display: 'flex', gap: 0.75, mb: section === 'dashboard' ? 2.5 : 1.5, flexWrap: 'wrap' }}>
        {SECTIONS.map(s => (
          <Box key={s.key} onClick={() => setSection(s.key)} sx={{
            px: 2, py: 0.75, borderRadius: '100px', cursor: 'pointer',
            fontSize: '13px', fontWeight: 700,
            background: section === s.key ? C.primary : 'transparent',
            color:      section === s.key ? C.primaryOn : C.text,
            border:     `1px solid ${section === s.key ? C.primary : C.loganBorder}`,
            transition: 'all 0.22s',
            '&:hover':  section === s.key ? {} : { borderColor: C.logan, background: C.loganDeep },
          }}>{s.label}</Box>
        ))}
      </Box>

      {/* Sub-tab nav (hidden on Табло) */}
      {SUB_TABS[section] && (
        <Box sx={{ display: 'flex', gap: 0.5, mb: 2.5, flexWrap: 'wrap',
                   pb: 1.5, borderBottom: `1px solid ${C.border}` }}>
          {SUB_TABS[section].map(sub => {
            const isActive = activeSub === sub.key
            return (
              <Box key={sub.key} onClick={() => setActiveSub(sub.key)} sx={{
                px: 1.5, py: 0.5, borderRadius: '100px', cursor: 'pointer',
                fontSize: '12px', fontWeight: 700,
                background: isActive ? 'rgba(255,255,255,0.1)' : 'transparent',
                color:      isActive ? C.text : C.muted,
                border:     `1px solid ${isActive ? C.border : 'transparent'}`,
                transition: 'all 0.18s',
                '&:hover':  { color: C.text, background: 'rgba(255,255,255,0.06)' },
              }}>{sub.label}</Box>
            )
          })}
        </Box>
      )}

      {/* Section content */}
      {section === 'dashboard' && <DashboardTab t={t} lang={lang} goTo={goTo} />}

      {section === 'clients' && <>
        {clientSub === 'clients'       && <ClientsTab t={t} />}
        {clientSub === 'attention'     && <AdminAttentionTab />}
        {clientSub === 'online'        && <OnlineClientsTab t={t} />}
        {clientSub === 'online_access' && <OnlineAccessTab />}
        {clientSub === 'challenge'     && <ChallengeTab />}
        {clientSub === 'messages'      && <AdminMessagesTab />}
        {clientSub === 'coaches'       && <CoachesTab t={t} />}
        {clientSub === 'subscriptions' && <SubscriptionsTab t={t} lang={lang} />}
      </>}

      {section === 'finance' && fullAdmin && <>
        {financeSub === 'analytics' && <AnalyticsTab t={t} />}
        {financeSub === 'report'    && <ReportTab t={t} lang={lang} />}
        {financeSub === 'expenses'  && <ExpensesTab t={t} />}
        {financeSub === 'orders'    && <OrdersTab t={t} />}
      </>}

      {section === 'content' && <>
        {contentSub === 'programs' && <ProgramsTab />}
        {contentSub === 'synrg'    && <AdminSynrgTab />}
        {contentSub === 'site'     && <SiteTab />}
      </>}
    </Box>
  )
}
