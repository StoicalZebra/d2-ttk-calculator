import { useState, useMemo } from 'react'
import weapons from './data/weapons.json'
import modifiers from './data/modifiers.json'
import './App.css'

// Default HP in Destiny 2 PvP (post-resilience rework)
const DEFAULT_HP = 230

// Weapon stat scaling constants (from Reference sheet)
const WEAPON_STAT_BASE = 100
const WEAPON_STAT_SCALING = 0.05 // 5% damage increase per 10 stat points

// Simple fuzzy search
function fuzzyMatch(text, query) {
  const lowerText = text.toLowerCase()
  const lowerQuery = query.toLowerCase()

  // Check if all query characters appear in order
  let textIndex = 0
  for (const char of lowerQuery) {
    const foundIndex = lowerText.indexOf(char, textIndex)
    if (foundIndex === -1) return false
    textIndex = foundIndex + 1
  }
  return true
}

// Calculate time between shots in ms from RPM
function getTimeBetweenShots(rpm) {
  if (!rpm) return 0
  return (60 / rpm) * 1000
}

// Calculate shots to kill and optimal crit ratio
function calculateTTK(weapon, targetHP, damageMultiplier = 1, critAccuracy = 1) {
  const bodyDmg = weapon.baseDamage.body * damageMultiplier
  const critDmg = weapon.baseDamage.crit * damageMultiplier

  if (bodyDmg <= 0 || critDmg <= 0) {
    return { shotsToKill: 0, ttk: 0, optimalCombo: 'N/A', critRatio: 0 }
  }

  // Find optimal combination of crits and body shots
  let bestShots = Infinity
  let bestCrits = 0
  let bestBodies = 0

  // Try different crit counts
  for (let crits = 0; crits <= 50; crits++) {
    const critDamage = crits * critDmg
    if (critDamage >= targetHP) {
      if (crits < bestShots) {
        bestShots = crits
        bestCrits = crits
        bestBodies = 0
      }
      break
    }

    const remainingHP = targetHP - critDamage
    const bodiesNeeded = Math.ceil(remainingHP / bodyDmg)
    const totalShots = crits + bodiesNeeded

    if (totalShots < bestShots) {
      bestShots = totalShots
      bestCrits = crits
      bestBodies = bodiesNeeded
    }
  }

  // Calculate realistic TTK based on crit accuracy
  const effectiveDamagePerShot = (critDmg * critAccuracy) + (bodyDmg * (1 - critAccuracy))
  const realisticShots = Math.ceil(targetHP / effectiveDamagePerShot)

  const timeBetweenShots = getTimeBetweenShots(weapon.rpm)
  const ttk = (realisticShots - 1) * timeBetweenShots // First shot is instant

  return {
    shotsToKill: realisticShots,
    optimalShots: bestShots,
    ttk: Math.round(ttk),
    optimalCombo: `${bestCrits}c${bestBodies}b`,
    critRatio: bestShots > 0 ? (bestCrits / bestShots) : 0,
    bodyDamage: Math.round(bodyDmg * 100) / 100,
    critDamage: Math.round(critDmg * 100) / 100
  }
}

// Calculate optimal combo for given damage values and HP
function findOptimalCombo(bodyDmg, critDmg, targetHP) {
  let bestShots = Infinity
  let bestCrits = 0
  let bestBodies = 0

  for (let crits = 0; crits <= 50; crits++) {
    const critDamage = crits * critDmg
    if (critDamage >= targetHP) {
      if (crits < bestShots) {
        bestShots = crits
        bestCrits = crits
        bestBodies = 0
      }
      break
    }

    const remainingHP = targetHP - critDamage
    const bodiesNeeded = Math.ceil(remainingHP / bodyDmg)
    const totalShots = crits + bodiesNeeded

    if (totalShots < bestShots) {
      bestShots = totalShots
      bestCrits = crits
      bestBodies = bodiesNeeded
    }
  }

  return { crits: bestCrits, bodies: bestBodies, total: bestShots }
}

// Calculate dynamic breakpoints based on current damage values
function calculateBreakpoints(bodyDmg, critDmg, targetHP) {
  const breakpoints = []

  // Get base optimal combo (at weapon stat 100)
  const baseCombo = findOptimalCombo(bodyDmg, critDmg, targetHP)

  // Check weapon stats from 101 to 200
  let lastCombo = baseCombo

  for (let stat = 101; stat <= 200; stat++) {
    // Calculate damage multiplier for this weapon stat
    const statBonus = (stat - WEAPON_STAT_BASE) * WEAPON_STAT_SCALING / WEAPON_STAT_BASE
    const multiplier = 1 + statBonus

    const boostedBody = bodyDmg * multiplier
    const boostedCrit = critDmg * multiplier

    const newCombo = findOptimalCombo(boostedBody, boostedCrit, targetHP)

    // Check if combo changed
    if (newCombo.crits !== lastCombo.crits || newCombo.bodies !== lastCombo.bodies) {
      breakpoints.push({
        weaponStat: stat,
        crits: newCombo.crits,
        bodies: newCombo.bodies,
        combo: `${newCombo.crits}c${newCombo.bodies}b`
      })
      lastCombo = newCombo
    }
  }

  return breakpoints
}

// Group weapons by type
function groupWeaponsByType(weaponList) {
  return weaponList.reduce((acc, weapon) => {
    if (!acc[weapon.type]) {
      acc[weapon.type] = []
    }
    acc[weapon.type].push(weapon)
    return acc
  }, {})
}

// Filter modifiers by category
function filterModifiersByCategory(mods, categories) {
  return mods.filter(m => categories.includes(m.category))
}

function App() {
  const [selectedType, setSelectedType] = useState('')
  const [selectedFrame, setSelectedFrame] = useState('')
  const [critAccuracy, setCritAccuracy] = useState(100)
  const [activeModifiers, setActiveModifiers] = useState([])
  const [customHP, setCustomHP] = useState('')
  const [showAllModifiers, setShowAllModifiers] = useState(false)
  const [modifierSearch, setModifierSearch] = useState('')

  const weaponsByType = useMemo(() => groupWeaponsByType(weapons), [])
  const weaponTypes = useMemo(() => Object.keys(weaponsByType).sort(), [weaponsByType])

  const framesForType = useMemo(() => {
    if (!selectedType) return []
    return weaponsByType[selectedType] || []
  }, [selectedType, weaponsByType])

  const selectedWeapon = useMemo(() => {
    if (!selectedType || !selectedFrame) return null
    return weapons.find(w => w.type === selectedType && w.frame === selectedFrame)
  }, [selectedType, selectedFrame])

  // Separate modifiers into damage buffs and trait perks (alphabetical)
  const damageBuff = useMemo(() => {
    return filterModifiersByCategory(modifiers, ['Trait'])
      .filter(m => m.bodyMult > 1 || m.critMult > 1)
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [])

  // Filter modifiers by search, then limit if not showing all
  const filteredModifiers = useMemo(() => {
    if (!modifierSearch.trim()) return damageBuff
    return damageBuff.filter(m => fuzzyMatch(m.name, modifierSearch))
  }, [damageBuff, modifierSearch])

  // Split into active (selected) and inactive, both alphabetical
  const { activeList, inactiveList } = useMemo(() => {
    const active = filteredModifiers
      .filter(m => activeModifiers.includes(m.name))
      .sort((a, b) => a.name.localeCompare(b.name))
    const inactive = filteredModifiers
      .filter(m => !activeModifiers.includes(m.name))
    return { activeList: active, inactiveList: inactive }
  }, [filteredModifiers, activeModifiers])

  const displayedModifiers = useMemo(() => {
    // Active modifiers always show at top, then inactive
    const combined = [...activeList, ...inactiveList]
    // If searching, show all matches; otherwise respect the show all toggle
    if (modifierSearch.trim()) return combined
    return showAllModifiers ? combined : combined.slice(0, Math.max(20, activeList.length))
  }, [activeList, inactiveList, showAllModifiers, modifierSearch])

  // Calculate total damage multiplier from active modifiers
  const totalMultiplier = useMemo(() => {
    if (activeModifiers.length === 0) return 1
    return activeModifiers.reduce((mult, modName) => {
      const mod = modifiers.find(m => m.name === modName)
      return mod ? mult * mod.bodyMult : mult
    }, 1)
  }, [activeModifiers])

  // Target HP calculation
  const targetHP = useMemo(() => {
    if (customHP && !isNaN(parseInt(customHP))) {
      return parseInt(customHP)
    }
    return DEFAULT_HP
  }, [customHP])

  // TTK calculation
  const ttkResult = useMemo(() => {
    if (!selectedWeapon) return null
    return calculateTTK(selectedWeapon, targetHP, totalMultiplier, critAccuracy / 100)
  }, [selectedWeapon, targetHP, totalMultiplier, critAccuracy])

  // Dynamic breakpoints calculation (recalculates when damage modifiers change)
  const dynamicBreakpoints = useMemo(() => {
    if (!selectedWeapon || !ttkResult) return []

    // Use the buffed damage values to calculate breakpoints
    const bodyDmg = ttkResult.bodyDamage
    const critDmg = ttkResult.critDamage

    return calculateBreakpoints(bodyDmg, critDmg, targetHP)
  }, [selectedWeapon, ttkResult, targetHP])

  const toggleModifier = (modName) => {
    setActiveModifiers(prev =>
      prev.includes(modName)
        ? prev.filter(m => m !== modName)
        : [...prev, modName]
    )
  }

  const handleTypeChange = (type) => {
    setSelectedType(type)
    setSelectedFrame('')
  }

  return (
    <div className="min-h-screen bg-gray-900 text-gray-100">
      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* Header */}
        <header className="text-center mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">
            D2 TTK Calculator
          </h1>
          <p className="text-gray-400">Destiny 2 Weapon Time-to-Kill Calculator</p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column - Weapon Selection */}
          <div className="space-y-6">
            <div className="bg-gray-800 rounded-lg p-6">
              <h2 className="text-lg font-semibold mb-4 text-cyan-400">Weapon Selection</h2>

              {/* Weapon Type */}
              <div className="mb-4">
                <label className="block text-sm text-gray-400 mb-2">Weapon Type</label>
                <select
                  value={selectedType}
                  onChange={(e) => handleTypeChange(e.target.value)}
                  className="w-full bg-gray-700 border border-gray-600 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="">Select type...</option>
                  {weaponTypes.map(type => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </div>

              {/* Frame/Archetype */}
              <div className="mb-4">
                <label className="block text-sm text-gray-400 mb-2">Frame / Archetype</label>
                <select
                  value={selectedFrame}
                  onChange={(e) => setSelectedFrame(e.target.value)}
                  disabled={!selectedType}
                  className="w-full bg-gray-700 border border-gray-600 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-cyan-500 disabled:opacity-50"
                >
                  <option value="">Select frame...</option>
                  {framesForType.map(weapon => (
                    <option key={weapon.lookup} value={weapon.frame}>
                      {weapon.frame} {weapon.rpm > 0 ? `(${weapon.rpm} RPM)` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Weapon Stats Preview */}
              {selectedWeapon && (
                <div className="mt-4 pt-4 border-t border-gray-700">
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <span className="text-gray-400">Base Body:</span>
                      <span className="ml-2 text-white">{selectedWeapon.baseDamage.body}</span>
                    </div>
                    <div>
                      <span className="text-gray-400">Base Crit:</span>
                      <span className="ml-2 text-yellow-400">{selectedWeapon.baseDamage.crit}</span>
                    </div>
                    <div>
                      <span className="text-gray-400">RPM:</span>
                      <span className="ml-2 text-white">{selectedWeapon.rpm}</span>
                    </div>
                    <div>
                      <span className="text-gray-400">Ammo:</span>
                      <span className="ml-2 text-white">{selectedWeapon.ammo}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Target Settings */}
            <div className="bg-gray-800 rounded-lg p-6">
              <h2 className="text-lg font-semibold mb-4 text-cyan-400">Target Settings</h2>

              {/* HP Setting */}
              <div className="mb-4">
                <label className="block text-sm text-gray-400 mb-2">
                  Target HP
                  <span className="text-gray-500 ml-2">(default: {DEFAULT_HP})</span>
                </label>
                <input
                  type="number"
                  value={customHP}
                  onChange={(e) => setCustomHP(e.target.value)}
                  placeholder={DEFAULT_HP.toString()}
                  className="w-full bg-gray-700 border border-gray-600 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              {/* Crit Accuracy */}
              <div>
                <label className="block text-sm text-gray-400 mb-2">
                  Crit Accuracy: <span className="text-white font-medium">{critAccuracy}%</span>
                </label>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={critAccuracy}
                  onChange={(e) => setCritAccuracy(parseInt(e.target.value))}
                  className="w-full accent-cyan-500"
                />
                <div className="flex justify-between text-xs text-gray-500 mt-1">
                  <span>0%</span>
                  <span>100%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Middle Column - Damage Modifiers */}
          <div className="bg-gray-800 rounded-lg p-6 flex flex-col">
            <h2 className="text-lg font-semibold mb-4 text-cyan-400">Damage Modifiers</h2>

            {/* Search Bar */}
            <div className="mb-4">
              <input
                type="text"
                value={modifierSearch}
                onChange={(e) => setModifierSearch(e.target.value)}
                placeholder="Search modifiers..."
                className="w-full bg-gray-700 border border-gray-600 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-cyan-500 text-sm"
              />
            </div>

            {activeModifiers.length > 0 && (
              <div className="mb-4 p-3 bg-gray-700 rounded-lg">
                <div className="text-sm text-gray-400 mb-1">Active Multiplier</div>
                <div className="text-2xl font-bold text-green-400">
                  {(totalMultiplier * 100).toFixed(1)}%
                </div>
              </div>
            )}

            <div className={`space-y-2 overflow-y-auto pr-2 flex-1 ${showAllModifiers || modifierSearch ? 'max-h-[500px]' : 'max-h-72'}`}>
              {displayedModifiers.map(mod => (
                <button
                  key={mod.name}
                  onClick={() => toggleModifier(mod.name)}
                  className={`w-full text-left px-3 py-2 rounded-lg transition-colors ${
                    activeModifiers.includes(mod.name)
                      ? 'bg-cyan-600 text-white'
                      : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <span className="text-sm">{mod.name}</span>
                    <span className={`text-xs ${activeModifiers.includes(mod.name) ? 'text-cyan-200' : 'text-gray-400'}`}>
                      {((mod.bodyMult - 1) * 100).toFixed(0)}%
                    </span>
                  </div>
                </button>
              ))}
              {displayedModifiers.length === 0 && (
                <div className="text-gray-500 text-sm text-center py-4">
                  No modifiers found
                </div>
              )}
            </div>

            {!modifierSearch && filteredModifiers.length > 20 && (
              <button
                onClick={() => setShowAllModifiers(!showAllModifiers)}
                className="mt-4 text-sm text-cyan-400 hover:text-cyan-300"
              >
                {showAllModifiers ? 'Show Less' : `Show All (${filteredModifiers.length})`}
              </button>
            )}
          </div>

          {/* Right Column - Results */}
          <div className="bg-gray-800 rounded-lg p-6">
            <h2 className="text-lg font-semibold mb-4 text-cyan-400">Results</h2>

            {ttkResult ? (
              <div className="space-y-6">
                {/* Primary TTK Display */}
                <div className="text-center p-6 bg-gradient-to-br from-gray-700 to-gray-800 rounded-xl">
                  <div className="text-gray-400 text-sm mb-1">Time to Kill</div>
                  <div className="text-5xl font-bold text-white mb-1">
                    {(ttkResult.ttk / 1000).toFixed(2)}<span className="text-2xl text-gray-400">s</span>
                  </div>
                  <div className="text-gray-500 text-sm">
                    ({ttkResult.ttk} ms)
                  </div>
                </div>

                {/* Shots to Kill */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-gray-700 rounded-lg p-4 text-center">
                    <div className="text-gray-400 text-xs mb-1">Shots to Kill</div>
                    <div className="text-3xl font-bold text-white">{ttkResult.shotsToKill}</div>
                  </div>
                  <div className="bg-gray-700 rounded-lg p-4 text-center">
                    <div className="text-gray-400 text-xs mb-1">Optimal Combo</div>
                    <div className="text-2xl font-bold text-yellow-400">{ttkResult.optimalCombo}</div>
                  </div>
                </div>

                {/* Weapon Stat Breakpoints - Dynamic calculation */}
                <div className="p-4 bg-gray-700/50 rounded-lg">
                  <h3 className="text-sm font-semibold text-cyan-400 mb-3">
                    Weapon Stat Breakpoints
                    <span className="text-gray-500 font-normal ml-2">(101-200)</span>
                  </h3>
                  {dynamicBreakpoints.length > 0 ? (
                    <>
                      <div className="space-y-2">
                        {dynamicBreakpoints.map((bp, idx) => {
                          // Compare to current optimal (with modifiers applied)
                          const currentCombo = findOptimalCombo(ttkResult.bodyDamage, ttkResult.critDamage, targetHP)
                          const currentTotalShots = currentCombo.crits + currentCombo.bodies
                          const bpTotalShots = bp.crits + bp.bodies
                          const isTtkShift = bpTotalShots < currentTotalShots

                          return (
                            <div
                              key={idx}
                              className={`flex justify-between items-center px-3 py-2 rounded-lg ${
                                isTtkShift
                                  ? 'bg-red-900/30 border border-red-700/50'
                                  : 'bg-orange-900/30 border border-orange-700/50'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span className={`text-xs font-medium px-2 py-0.5 rounded ${
                                  isTtkShift ? 'bg-red-700 text-red-100' : 'bg-orange-700 text-orange-100'
                                }`}>
                                  {bp.weaponStat}
                                </span>
                                <span className="text-gray-300 text-sm">
                                  {isTtkShift ? 'TTK shift' : 'Crit% shift'}
                                </span>
                              </div>
                              <span className={`font-mono font-medium ${
                                isTtkShift ? 'text-red-400' : 'text-orange-400'
                              }`}>
                                {bp.combo}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                      <p className="text-xs text-gray-500 mt-3">
                        <span className="text-orange-400">Orange</span> = Crit% shift | <span className="text-red-400">Red</span> = TTK shift
                      </p>
                    </>
                  ) : (
                    <p className="text-gray-500 text-sm">
                      No breakpoints in 101-200 range
                      {totalMultiplier > 1 && (
                        <span className="block text-xs mt-1 text-gray-600">
                          (damage buff already optimizes combo)
                        </span>
                      )}
                    </p>
                  )}
                </div>

                {/* Damage Values */}
                <div className="space-y-3">
                  <div className="flex justify-between items-center py-2 border-b border-gray-700">
                    <span className="text-gray-400">Body Damage</span>
                    <span className="text-white font-medium">{ttkResult.bodyDamage}</span>
                  </div>
                  <div className="flex justify-between items-center py-2 border-b border-gray-700">
                    <span className="text-gray-400">Crit Damage</span>
                    <span className="text-yellow-400 font-medium">{ttkResult.critDamage}</span>
                  </div>
                  <div className="flex justify-between items-center py-2 border-b border-gray-700">
                    <span className="text-gray-400">Target HP</span>
                    <span className="text-white font-medium">{targetHP}</span>
                  </div>
                  <div className="flex justify-between items-center py-2">
                    <span className="text-gray-400">Damage Mult</span>
                    <span className={`font-medium ${totalMultiplier > 1 ? 'text-green-400' : 'text-white'}`}>
                      x{totalMultiplier.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-12 text-gray-500">
                <div className="text-4xl mb-4">🎯</div>
                <p>Select a weapon to see TTK results</p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <footer className="mt-12 text-center text-gray-500 text-sm space-y-2">
          <p>
            Built from{' '}
            <a
              href="https://docs.google.com/spreadsheets/d/1FWMC-Vd_bGEoRkkrn3drWIORCFYyWQVMNlMasa4OE6I/edit?usp=drive_link"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-400 hover:text-cyan-300 underline"
            >
              Destiny WeaponStat Chart v1.15
            </a>
          </p>
          <p>Values may change with game updates.</p>
        </footer>
      </div>
    </div>
  )
}

export default App
