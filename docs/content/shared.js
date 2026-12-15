export const GROUP_ORDER = ["Theming","Actions","Forms","Feedback","Surfaces","Navigation","Overlays"];

// Physics settings a feel preset, an element's config, or a cascade scope can carry, beyond the six dials
export const SETTINGS = [
  { "name": "tempo", "unit": "× time", "default": "1", "description": "A time scale on everything the body does: 0.5 runs presses, waves, ripples, and flares at half speed, 2 at double. It composes with viscosity, which sets the springs; tempo then scales time on top. Bounded 0.1–4." },
  { "name": "ring", "unit": "damping ratio", "default": "0 (off)", "description": "Sets every spring pair to one damping ratio after the dials: 1 returns with no overshoot, lower values ring more, and 0 leaves the springs as the feel and bounce set them. Bounded 0–1.6; a positive value under 0.18 counts as 0.18, since lower rings for minutes." },
  { "name": "pressSize", "unit": "×", "default": "1", "description": "Multiplies how far a push moves the surface (its impulses, held forces, held shape, and caps) after the dials; 0 stills presses entirely. Bounded 0–4." },
  { "name": "reach", "unit": "×", "default": "1", "description": "Multiplies how wide a press and a rim wave's fronts spread along the edge, after the dials. Bounded 0.25–4." },
  { "name": "pressSink", "unit": "CSS px", "default": "3 (0 on jelly-* tags)", "description": "How far the rim recedes under a full press; the depth dial scales it. Bodies much smaller than twice the sink recede less. Bounded 0–40." },
  { "name": "pressTilt", "unit": "0–1", "default": "0.5 (0 on jelly-* tags)", "description": "The share of full tilt a press tips the body toward the pointer; axisDepth, which the depth dial scales, sets how far full tilt goes. Bounded 0–1." },
  { "name": "idleFlareRise", "unit": "s", "default": "0", "description": "How long a resting flare takes to swell before it throws off its rim wave; 0 lands at once. Bounded 0–4." },
  { "name": "idleFlareGapMin, idleFlareGapMax", "unit": "s", "default": "5, 12", "description": "The range each gap between resting flares is drawn from. Bounded 0.5–30 and 0.5–60." },
  { "name": "idleDriftTurnMin, idleDriftTurnMax", "unit": "s", "default": "4, 10", "description": "The range each interval between the drift's heading changes is drawn from. Bounded 0.5–60 and 0.5–120." }
];

export const GLASS_ROWS = [
  {
    "name": "material",
    "type": "string (a registered material preset; \"matte\", \"gloss\", \"clear\", \"tinted\", \"frosted\", and \"seaglass\" are built in, and \"glass\" names \"clear\")",
    "default": "matte, or the nearest data-droplet-material scope"
  },
  {
    "name": "gloss",
    "type": "number (0–1)",
    "default": "unset (the material preset's setting)"
  },
  {
    "name": "clarity",
    "type": "number (0–1)",
    "default": "unset (the material preset's setting)"
  },
  {
    "name": "refraction",
    "type": "number (0–1)",
    "default": "unset (the material preset's setting)"
  },
  {
    "name": "frost",
    "type": "number (0–1)",
    "default": "unset (the material preset's setting)"
  },
  {
    "name": "tint-strength",
    "type": "number (0–1)",
    "default": "unset (the material preset's setting)"
  },
  {
    "name": "bezel",
    "type": "number (0–1)",
    "default": "unset (the material preset's setting)"
  },
  {
    "name": "contrast",
    "type": "\"none\" | \"halo\"",
    "default": "unset (protected)"
  }
];

export const RENDERING_EVENT = {
  "name": "droplet-renderingchange",
  "detail": "{ tier, quality, lensScale, reason }"
};

export const LINK_ROWS = [
  {
    "name": "href",
    "type": "string",
    "default": "unset"
  },
  {
    "name": "target",
    "type": "string",
    "default": "unset"
  },
  {
    "name": "rel",
    "type": "string",
    "default": "unset"
  },
  {
    "name": "download",
    "type": "string",
    "default": "unset"
  }
];

export const PANEL_COLOR = {
  "name": "color",
  "type": "string (any CSS color)",
  "default": "unset (the surface token)"
};

export const FLOATING_QUALITY = {
  "name": "quality",
  "type": "\"low\" | \"medium\" | \"high\"",
  "default": "medium, or the nearest data-droplet-quality scope"
};

export const IN_FLOW_QUALITY = {
  "name": "quality",
  "type": "\"low\" | \"medium\" | \"high\"",
  "default": "medium, or the nearest data-droplet-quality scope"
};

export const RENDERING_TIER = {
  "name": "renderingTier",
  "type": "\"lens\" | \"refract\" | \"mirror\" | \"blur\" | \"tint\" | \"opaque\" | null"
};

