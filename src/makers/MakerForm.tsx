import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  VINITORUM,
  entryStore,
  localToday,
  newEntryId,
  SIGNAL_LABELS,
  SIGNALS,
  type DistinctField,
  type Maker,
  type MakerFields,
  type Signal,
} from '../entries/index.ts'
import PlaceFields from '../form/PlaceFields.tsx'
import { readMaker } from './read.ts'

// The winemaker form: one screen in two modes, new and edit, as the wine
// form is. It writes through the seam alone, and validation is the seam's.
// The name is the one required field and comes first; Save is held at the
// foot.
//
// Estate and event offer the member's own earlier values, from this book
// alone, and accept anything new. Country and region are chosen from the
// common list. The three signals are each marked or left; there is no
// rating, and no field for a biography or a note.

interface Values {
  name: string
  estate: string
  country: string
  region: string
  event: string
  dateMet: string
  signals: Record<Signal, boolean>
}

function valuesOf(maker?: Maker): Values {
  return {
    name: maker?.name ?? '',
    estate: maker?.estate ?? '',
    country: maker?.country ?? '',
    region: maker?.region ?? '',
    event: maker?.event ?? '',
    dateMet: maker ? (maker.dateMet ?? '') : localToday(),
    signals: {
      feltCloseTo: maker?.feltCloseTo === true,
      memorableEncounter: maker?.memorableEncounter === true,
      stayedWithMe: maker?.stayedWithMe === true,
    },
  }
}

// An empty optional field is absent rather than an empty string. A signal
// is stored either way, so that one taken off on one device is taken off on
// the others.
function fieldsOf(v: Values): MakerFields {
  const optional = (s: string) => s.trim() || undefined
  return {
    name: v.name.trim(),
    estate: optional(v.estate),
    country: optional(v.country),
    region: optional(v.region),
    event: optional(v.event),
    dateMet: optional(v.dateMet),
    ...v.signals,
  }
}

function withoutAbsent(fields: MakerFields): MakerFields {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as unknown as MakerFields
}

const DISTINCT = ['estate', 'event'] as const satisfies readonly DistinctField[]

type Offered = Partial<Record<(typeof DISTINCT)[number], string[]>>

function useDistinct(): Offered {
  const [distinct, setDistinct] = useState<Offered>({})
  useEffect(() => {
    let live = true
    for (const field of DISTINCT) {
      entryStore.listDistinct(VINITORUM, field).then(
        (values) => live && setDistinct((d) => ({ ...d, [field]: values })),
        () => {},
      )
    }
    return () => {
      live = false
    }
  }, [])
  return distinct
}

function MakerForm({ maker }: { maker?: Maker }) {
  const navigate = useNavigate()
  const distinct = useDistinct()
  const [id] = useState(() => maker?.id ?? newEntryId())
  const [values, setValues] = useState(() => valuesOf(maker))
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  const set = (key: 'name' | 'estate' | 'event' | 'dateMet') => (value: string) =>
    setValues((v) => ({ ...v, [key]: value }))

  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError(undefined)
    const fields = fieldsOf(values)
    try {
      if (maker) {
        await entryStore.updateEntry<Maker>(id, fields)
        navigate(`/vinitorum?maker=${id}`)
      } else {
        await entryStore.createEntry<Maker>(VINITORUM, { ...withoutAbsent(fields), id })
        navigate('/vinitorum')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  return (
    <form className="entry-form" onSubmit={save}>
      <div className="form-required">
        <label className="field">
          <span className="field-label">Name</span>
          <input
            name="name"
            value={values.name}
            onChange={(e) => set('name')(e.target.value)}
            autoComplete="off"
            autoCapitalize="words"
            required
          />
        </label>
        <label className="field">
          <span className="field-label">Estate</span>
          <input
            name="estate"
            value={values.estate}
            onChange={(e) => set('estate')(e.target.value)}
            list="estate-values"
            autoComplete="off"
            autoCapitalize="words"
          />
        </label>
      </div>

      <div className="form-optional">
        <PlaceFields
          country={values.country}
          region={values.region}
          onChange={(place) => setValues((v) => ({ ...v, ...place }))}
          subject="the winemaker"
        />
        <label className="field">
          <span className="field-label">Event</span>
          <input
            name="event"
            value={values.event}
            onChange={(e) => set('event')(e.target.value)}
            list="event-values"
            autoComplete="off"
            autoCapitalize="words"
          />
        </label>
        <label className="field">
          <span className="field-label">Date met</span>
          <input
            type="date"
            name="dateMet"
            value={values.dateMet}
            max={localToday()}
            onChange={(e) => set('dateMet')(e.target.value)}
          />
        </label>
        <fieldset className="signal-fields">
          <legend className="field-label">Signals</legend>
          {SIGNALS.map((signal) => (
            <label key={signal} className="signal-field">
              <input
                type="checkbox"
                name={signal}
                checked={values.signals[signal]}
                onChange={(e) =>
                  setValues((v) => ({ ...v, signals: { ...v.signals, [signal]: e.target.checked } }))
                }
              />
              <span>{SIGNAL_LABELS[signal]}</span>
            </label>
          ))}
          <p className="field-note">Each is marked or left on its own. Most meetings carry none.</p>
        </fieldset>
      </div>

      {DISTINCT.map((field) => (
        <datalist key={field} id={`${field}-values`}>
          {distinct[field]?.map((value) => <option key={value} value={value} />)}
        </datalist>
      ))}

      <nav className="screen-actions">
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="action" type="submit" disabled={saving}>Save</button>
      </nav>
    </form>
  )
}

function FormScreen({ title, back, children }: {
  title: string
  back: string
  children: ReactNode
}) {
  return (
    <main className="screen screen-form">
      <header className="screen-header">
        <Link className="back" to={back}>‹ The Book</Link>
        <h1 className="screen-title">{title}</h1>
      </header>
      {children}
    </main>
  )
}

export function NewMaker() {
  return (
    <FormScreen title="Add winemaker" back="/vinitorum">
      <MakerForm />
    </FormScreen>
  )
}

export function EditMaker() {
  const { id = '' } = useParams()
  const [maker, setMaker] = useState<Maker | null>()

  useEffect(() => {
    let live = true
    readMaker(id).then(
      (read) => live && setMaker(read ?? null),
      () => live && setMaker(null),
    )
    return () => {
      live = false
    }
  }, [id])

  return (
    <FormScreen title="Edit winemaker" back={`/vinitorum?maker=${id}`}>
      {maker === null && <p className="book-line">This winemaker could not be found.</p>}
      {maker && <MakerForm maker={maker} />}
    </FormScreen>
  )
}
