import { useState } from 'react'
import { COUNTRIES, regionsIn } from '../reference/common.ts'
import { OTHER, choiceOf, requestHref } from '../reference/places.ts'

// Country and region, chosen from the common list as the wine form chooses
// them: a country, then one of its regions. Each list ends in Other, which
// opens a field for a name the list lacks; the name is stored as typed and
// has no place on the map until the list holds it. What is stored is the
// two names, as text.
//
// The wine form carries these same fields in its own body and is left as it
// stands; this is the winemakers' form's copy of them, and a change to how a
// place is chosen is made in both.

function PlaceFields({ country, region, onChange, subject }: {
  country: string
  region: string
  onChange: (place: { country: string; region: string }) => void
  // What the note says will have no place on the map: 'the winemaker'.
  subject: string
}) {
  // Other stands chosen where the stored name is not one the list offers,
  // and from then on until the member chooses a listed one.
  const [countryOther, setCountryOther] = useState(() => choiceOf(country, COUNTRIES) === OTHER)
  const [regionOther, setRegionOther] = useState(() => choiceOf(region, regionsIn(country)) === OTHER)

  // A country's regions are its own, so choosing another country clears a
  // region that is not among the new one's; a typed region is kept.
  function chooseCountry(choice: string) {
    const other = choice === OTHER
    setCountryOther(other)
    const next = other ? '' : choice
    const keeps = regionOther || regionsIn(next).includes(region)
    onChange({ country: next, region: keeps ? region : '' })
  }

  function chooseRegion(choice: string) {
    const other = choice === OTHER
    setRegionOther(other)
    onChange({ country, region: other ? '' : choice })
  }

  // With no listed country chosen there is no list of regions to offer, and
  // the region is typed.
  const regions = countryOther ? [] : regionsIn(country)
  const typesRegion = regionOther || regions.length === 0

  return (
    <>
      <label className="field">
        <span className="field-label">Country</span>
        <select name="country" value={countryOther ? OTHER : country} onChange={(e) => chooseCountry(e.target.value)}>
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
            value={country}
            onChange={(e) => onChange({ country: e.target.value, region })}
            autoComplete="off"
            autoCapitalize="words"
          />
        </label>
      )}
      {regions.length > 0 && (
        <label className="field">
          <span className="field-label">Region</span>
          <select name="region" value={regionOther ? OTHER : region} onChange={(e) => chooseRegion(e.target.value)}>
            <option value="" />
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
            <option value={OTHER}>{OTHER}</option>
          </select>
        </label>
      )}
      {typesRegion && (
        <label className="field">
          <span className="field-label">{regions.length > 0 ? 'Region, as you would name it' : 'Region'}</span>
          <input
            name="region-other"
            value={region}
            onChange={(e) => onChange({ country, region: e.target.value })}
            autoComplete="off"
            autoCapitalize="words"
          />
        </label>
      )}
      {typesRegion && region.trim() !== '' && (
        <p className="field-note">
          This region is not on the list yet, so {subject} will have no place on the map.{' '}
          <a href={requestHref(country, region)}>Request this region</a>
        </p>
      )}
    </>
  )
}

export default PlaceFields
