import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  CODEX,
  entryStore,
  localToday,
  newEntryId,
  type DistinctField,
  type Entry,
  type EntryFields,
} from '../entries/index.ts'
import { COUNTRIES, regionsIn } from '../reference/common.ts'
import { COLOUR_LABELS, COLOURS, colourOf } from '../reference/grapes.ts'
import { OTHER, choiceOf, requestHref } from '../reference/places.ts'

// The entry form: one screen in two modes, new and edit. It writes through
// the seam alone, and validation is the seam's; the form's own constraints
// only spare a round trip. The four required fields come first and Save is
// held at the foot, so on a phone both are in view without scrolling.
//
// Autocomplete offers the member's own prior values for producer and grape
// and accepts anything new. Colour follows the grape until the member
// chooses one; a grape the catalogue does not know leaves it unset.
//
// Country and region are chosen from the common list: a country, then one
// of its regions. Each list ends in Other, which opens a field for a name
// the list lacks; the wine stores that name as typed and has no place on
// the map until the list holds it. The stored fields are unchanged: the two
// names, as text.

type Values = Record<keyof EntryFields, string>

function valuesOf(entry?: Entry): Values {
  return {
    producer: entry?.producer ?? '',
    wine: entry?.wine ?? '',
    vintage: entry?.vintage ?? '',
    rating: entry ? entry.rating.toFixed(1) : '',
    grape: entry?.grape ?? '',
    colour: entry?.colour ?? '',
    country: entry?.country ?? '',
    region: entry?.region ?? '',
    dateTasted: entry ? (entry.dateTasted ?? '') : localToday(),
  }
}

// An empty optional field is absent rather than an empty string.
function fieldsOf(v: Values): EntryFields {
  const optional = (s: string) => s.trim() || undefined
  return {
    producer: v.producer.trim(),
    wine: v.wine.trim(),
    vintage: v.vintage.trim(),
    rating: Number(v.rating.trim().replace(',', '.')),
    grape: optional(v.grape),
    colour: optional(v.colour),
    country: optional(v.country),
    region: optional(v.region),
    dateTasted: optional(v.dateTasted),
  }
}

function withoutAbsent(fields: EntryFields): EntryFields {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as unknown as EntryFields
}

const DISTINCT: DistinctField[] = ['producer', 'grape']

function useDistinct(): Partial<Record<DistinctField, string[]>> {
  const [distinct, setDistinct] = useState<Partial<Record<DistinctField, string[]>>>({})
  useEffect(() => {
    let live = true
    for (const field of DISTINCT) {
      entryStore.listDistinct(CODEX, field).then(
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

function EntryForm({ entry }: { entry?: Entry }) {
  const navigate = useNavigate()
  const distinct = useDistinct()
  const [id] = useState(() => entry?.id ?? newEntryId())
  const [values, setValues] = useState(() => valuesOf(entry))
  // A stored colour other than the grape's own was the member's choice.
  const [colourChosen, setColourChosen] = useState(
    () => !!entry && (entry.colour ?? '') !== (colourOf(entry.grape ?? '') ?? ''),
  )
  // Other stands chosen where the stored name is not one the list offers,
  // and from then on until the member chooses a listed one.
  const [countryOther, setCountryOther] = useState(() => choiceOf(values.country, COUNTRIES) === OTHER)
  const [regionOther, setRegionOther] = useState(
    () => choiceOf(values.region, regionsIn(values.country)) === OTHER,
  )
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  const set = (key: keyof Values) => (value: string) =>
    setValues((v) => ({ ...v, [key]: value }))

  function setGrape(grape: string) {
    setValues((v) => ({
      ...v,
      grape,
      colour: colourChosen ? v.colour : (colourOf(grape) ?? ''),
    }))
  }

  // A country's regions are its own, so choosing another country clears a
  // region that is not among the new one's; a typed region is kept.
  function chooseCountry(choice: string) {
    const other = choice === OTHER
    setCountryOther(other)
    setValues((v) => {
      const country = other ? '' : choice
      const keeps = regionOther || regionsIn(country).includes(v.region)
      return { ...v, country, region: keeps ? v.region : '' }
    })
  }

  function chooseRegion(choice: string) {
    const other = choice === OTHER
    setRegionOther(other)
    set('region')(other ? '' : choice)
  }

  function setColour(colour: string) {
    setColourChosen(true)
    set('colour')(colour)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError(undefined)
    const fields = fieldsOf(values)
    try {
      if (entry) {
        await entryStore.updateEntry(id, fields)
        navigate(`/?wine=${id}`)
      } else {
        await entryStore.createEntry(CODEX, { ...withoutAbsent(fields), id })
        navigate('/')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  // With no listed country chosen there is no list of regions to offer, and
  // the region is typed.
  const regions = countryOther ? [] : regionsIn(values.country)
  const typesRegion = regionOther || regions.length === 0

  const text = (key: keyof Values, label: string, list?: DistinctField) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        name={key}
        value={values[key]}
        onChange={(e) => (key === 'grape' ? setGrape : set(key))(e.target.value)}
        list={list && `${list}-values`}
        autoComplete="off"
        autoCapitalize="words"
        required={key === 'producer' || key === 'wine'}
      />
    </label>
  )

  return (
    <form className="entry-form" onSubmit={save}>
      <div className="form-required">
        {text('producer', 'Producer', 'producer')}
        {text('wine', 'Wine name')}
        <div className="field-pair">
          <label className="field">
            <span className="field-label">Vintage</span>
            <input
              name="vintage"
              value={values.vintage}
              onChange={(e) => set('vintage')(e.target.value.toUpperCase())}
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={4}
              pattern="\d{4}|NV"
              title="A four-digit year, or NV"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Rating</span>
            <input
              name="rating"
              value={values.rating}
              onChange={(e) => set('rating')(e.target.value)}
              inputMode="decimal"
              autoComplete="off"
              pattern="10([.,]0)?|\d([.,]\d)?"
              title="0.0 to 10.0, one decimal"
              required
            />
          </label>
        </div>
      </div>

      <div className="form-optional">
        {text('grape', 'Grape', 'grape')}
        <label className="field">
          <span className="field-label">Colour</span>
          <select name="colour" value={values.colour} onChange={(e) => setColour(e.target.value)}>
            <option value="" />
            {COLOURS.map((c) => <option key={c} value={c}>{COLOUR_LABELS[c]}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Country</span>
          <select
            name="country"
            value={countryOther ? OTHER : values.country}
            onChange={(e) => chooseCountry(e.target.value)}
          >
            <option value="" />
            {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
            <option value={OTHER}>{OTHER}</option>
          </select>
        </label>
        {countryOther && (
          <label className="field">
            <span className="field-label">Country, as you would name it</span>
            <input
              name="country-other"
              value={values.country}
              onChange={(e) => set('country')(e.target.value)}
              autoComplete="off"
              autoCapitalize="words"
            />
          </label>
        )}
        {regions.length > 0 && (
          <label className="field">
            <span className="field-label">Region</span>
            <select
              name="region"
              value={regionOther ? OTHER : values.region}
              onChange={(e) => chooseRegion(e.target.value)}
            >
              <option value="" />
              {regions.map((r) => <option key={r} value={r}>{r}</option>)}
              <option value={OTHER}>{OTHER}</option>
            </select>
          </label>
        )}
        {typesRegion && (
          <label className="field">
            <span className="field-label">
              {regions.length > 0 ? 'Region, as you would name it' : 'Region'}
            </span>
            <input
              name="region-other"
              value={values.region}
              onChange={(e) => set('region')(e.target.value)}
              autoComplete="off"
              autoCapitalize="words"
            />
          </label>
        )}
        {typesRegion && values.region.trim() !== '' && (
          <p className="field-note">
            This region is not on the list yet, so the wine will have no place on the map.{' '}
            <a href={requestHref(values.country, values.region)}>Request this region</a>
          </p>
        )}
        <label className="field">
          <span className="field-label">Date tasted</span>
          <input
            type="date"
            name="dateTasted"
            value={values.dateTasted}
            max={localToday()}
            onChange={(e) => set('dateTasted')(e.target.value)}
          />
        </label>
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
  back: { to: string; label: string }
  children: ReactNode
}) {
  return (
    <main className="screen screen-form">
      <header className="screen-header">
        <Link className="back" to={back.to}>‹ {back.label}</Link>
        <h1 className="screen-title">{title}</h1>
      </header>
      {children}
    </main>
  )
}

export function NewEntry() {
  return (
    <FormScreen title="Add wine" back={{ to: '/', label: 'The Book' }}>
      <EntryForm />
    </FormScreen>
  )
}

export function EditEntry() {
  const { id = '' } = useParams()
  const [entry, setEntry] = useState<Entry | null>()

  useEffect(() => {
    let live = true
    // A winemaker's identifier names no wine.
    entryStore.getEntry(id).then(
      (read) => live && setEntry(read?.codex === CODEX ? read : null),
      () => live && setEntry(null),
    )
    return () => {
      live = false
    }
  }, [id])

  return (
    <FormScreen title="Edit wine" back={{ to: `/?wine=${id}`, label: 'The Book' }}>
      {entry === null && <p className="book-line">This wine could not be found.</p>}
      {entry && <EntryForm entry={entry} />}
    </FormScreen>
  )
}
