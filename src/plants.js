// Plant illustrations for the garden, drawn as SVG strings so each growth stage is just a different drawing.

export const SPECIES = {
  daisy: { name: 'Daisy', blurb: 'Cream petals around a golden center.', color: '#efe7d6', accent: '#c79a2e' },
  poppy: { name: 'Poppy', blurb: 'Bold terracotta petals with a dark heart.', color: '#c4613f', accent: '#2b2a26' },
  tulip: { name: 'Tulip', blurb: 'A single golden cup.', color: '#d3a43a', accent: '#a87b1d' },
  bluebell: { name: 'Bluebell', blurb: 'A row of nodding slate-blue bells.', color: '#6d8fb0', accent: '#3f5f7a' },
};

// Growth is the total water a plant has received. Each stage begins at `at`.
export const STAGES = [
  { name: 'Seed', at: 0 },
  { name: 'Sprout', at: 10 },
  { name: 'Seedling', at: 30 },
  { name: 'Young plant', at: 60 },
  { name: 'Budding', at: 100 },
  { name: 'In bloom', at: 150 },
];
export const BLOOM_AT = STAGES[STAGES.length - 1].at;

export function stageOf(growth) {
  return STAGES.reduce((current, stage, index) => (growth >= stage.at ? index : current), 0);
}

const GROUND = 150;
const CENTER = 60;
const STEM_HEIGHT = [0, 24, 50, 76, 98, 108];
const LEAF_PAIRS = [0, 1, 2, 3, 3, 3];

function leaf(y, angle, scale, flip) {
  return `<path class="plant-leaf" d="M0 0C7-9 21-9 28 0C21 7 7 7 0 0Z" transform="translate(${CENTER} ${y}) scale(${flip ? -scale : scale} ${scale}) rotate(${-angle})"/>`;
}

function stemAndLeaves(stage) {
  const height = STEM_HEIGHT[stage];
  const top = GROUND - height;
  const stem = `<path class="plant-stem" d="M${CENTER} ${GROUND}C${CENTER - 3} ${GROUND - height * 0.35} ${CENTER + 3} ${GROUND - height * 0.7} ${CENTER} ${top}"/>`;
  const leaves = Array.from({ length: LEAF_PAIRS[stage] }, (_, pair) => {
    const y = GROUND - height * (0.22 + 0.2 * pair);
    const scale = stage === 1 ? 0.5 : 0.95 - pair * 0.14;
    const angle = 26 + pair * 7;
    return leaf(y, angle, scale, false) + leaf(y - 7, angle, scale, true);
  }).join('');
  return { svg: stem + leaves, top };
}

function bud(species, top) {
  const { color } = SPECIES[species];
  return `<ellipse cx="${CENTER}" cy="${top - 8}" rx="5.5" ry="9.5" fill="${color}"/>`
    + `<path class="plant-leaf" d="M${CENTER} ${top + 1}C${CENTER - 7} ${top - 2} ${CENTER - 7} ${top - 9} ${CENTER - 4} ${top - 12}C${CENTER - 3} ${top - 6} ${CENTER - 1} ${top - 2} ${CENTER} ${top + 1}Z"/>`
    + `<path class="plant-leaf" d="M${CENTER} ${top + 1}C${CENTER + 7} ${top - 2} ${CENTER + 7} ${top - 9} ${CENTER + 4} ${top - 12}C${CENTER + 3} ${top - 6} ${CENTER + 1} ${top - 2} ${CENTER} ${top + 1}Z"/>`;
}

function bloom(species, top) {
  const { color, accent } = SPECIES[species];
  const y = top - 10;
  if (species === 'daisy') {
    const petals = Array.from({ length: 12 }, (_, index) => `<ellipse cx="${CENTER}" cy="${y - 10}" rx="3.4" ry="9.5" fill="${color}" transform="rotate(${index * 30} ${CENTER} ${y})"/>`).join('');
    return petals + `<circle cx="${CENTER}" cy="${y}" r="5.5" fill="${accent}"/>`;
  }
  if (species === 'poppy') {
    const petals = Array.from({ length: 5 }, (_, index) => {
      const angle = (index / 5) * Math.PI * 2 - Math.PI / 2;
      return `<circle cx="${(CENTER + Math.cos(angle) * 8).toFixed(1)}" cy="${(y + Math.sin(angle) * 8).toFixed(1)}" r="10" fill="${color}" fill-opacity=".92"/>`;
    }).join('');
    return petals + `<circle cx="${CENTER}" cy="${y}" r="4.5" fill="${accent}"/>`;
  }
  if (species === 'tulip') {
    const base = top + 1;
    return `<path d="M${CENTER - 11} ${base - 20}C${CENTER - 13} ${base - 4} ${CENTER - 6} ${base} ${CENTER} ${base}C${CENTER + 6} ${base} ${CENTER + 13} ${base - 4} ${CENTER + 11} ${base - 20}L${CENTER + 5} ${base - 13}L${CENTER} ${base - 23}L${CENTER - 5} ${base - 13}Z" fill="${color}"/>`
      + `<path d="M${CENTER} ${base - 23}L${CENTER - 5} ${base - 13}" stroke="${accent}" stroke-width="1" fill="none"/>`;
  }
  // Bluebell: bells hang on short curved stalks, alternating sides up the top of the stem, with a bud at the tip.
  const bells = [[11, 22, 1.35], [-11, 11, 1.25], [10, 0, 1.1]].map(([dx, dy, size]) => {
    const x = CENTER + dx;
    const attach = top + dy;
    return `<path class="plant-stem" d="M${CENTER} ${attach - 6}Q${x} ${attach - 9} ${x} ${attach - 1}"/>`
      + `<path transform="translate(${x} ${attach}) scale(${size})" d="M-4.5 0Q-5.5 8-7.5 11L7.5 11Q5.5 8 4.5 0Q0-4-4.5 0Z" fill="${color}"/>`;
  }).join('');
  return bells + `<ellipse cx="${CENTER}" cy="${top - 4}" rx="2.6" ry="4" fill="${accent}"/>`;
}

const SOIL = `<ellipse class="plant-soil" cx="${CENTER}" cy="${GROUND + 4}" rx="34" ry="8"/>`;

export function plantSvg(species, growth, label) {
  const stage = stageOf(growth);
  let art;
  if (stage === 0) {
    art = `<ellipse cx="${CENTER}" cy="${GROUND - 2}" rx="5" ry="3.5" fill="#9a7a52"/><path class="plant-stem" d="M${CENTER} ${GROUND - 5}q1-3 3-4"/>`;
  } else {
    const { svg, top } = stemAndLeaves(stage);
    art = svg + (stage === 4 ? bud(species, top) : stage === 5 ? bloom(species, top) : '');
  }
  return `<svg class="plant" viewBox="0 0 120 165" role="img" aria-label="${label}">${SOIL}<g class="plant-sway">${art}</g>`
    + '<g class="plant-drops" aria-hidden="true"><circle cx="48" cy="40" r="2.4"/><circle cx="62" cy="30" r="2.4"/><circle cx="74" cy="44" r="2.4"/></g></svg>';
}

export function emptyPlotSvg() {
  return `<svg class="plant" viewBox="0 0 120 165" aria-hidden="true"><ellipse class="plant-soil plant-soil-empty" cx="${CENTER}" cy="${GROUND + 4}" rx="34" ry="8"/></svg>`;
}
