
const MAX_OUTPUT_LENGTH = 48000;

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function readText(value, fallback, maxLength = 1000) {
  if (typeof value !== "string") {
    return fallback;
  }

  const normalized = value.trim();

  return normalized && normalized.length <= maxLength
    ? normalized
    : fallback;
}

function readDuration(value) {
  const duration = Number(value);

  if (
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 60
  ) {
    throw new Error("A valid episode duration is required.");
  }

  return duration;
}

function resolveTemplateLanguage(value) {
  const language = readText(value, "English", 50);

  if (language.toLowerCase() !== "english") {
    throw new Error(
      "Deterministic screenplay templates currently support English only. Non-English production requires the approved multilingual screenplay generation route."
    );
  }

  return "English";
}

function distributeDuration(totalSeconds, percentages) {
  const values = percentages.map((percentage, index) => ({
    index,
    value: totalSeconds * percentage / 100
  }));

  const result = values.map(item => Math.floor(item.value));
  let remaining = totalSeconds - result.reduce(
    (sum, value) => sum + value,
    0
  );

  const fractions = values
    .map(item => ({
      index: item.index,
      fraction: item.value - Math.floor(item.value)
    }))
    .sort((a, b) => b.fraction - a.fraction);

  for (let index = 0; index < remaining; index += 1) {
    result[fractions[index].index] += 1;
  }

  return result;
}

function buildCharacterRoster(character) {
  const name = readText(character?.name, "Ragnar", 150);

  const description = [
    character?.description,
    character?.personality,
    character?.backstory,
    character?.appearance,
    character?.voice_description
  ]
    .filter(value => typeof value === "string" && value.trim())
    .join(" ")
    .slice(0, 1500);

  return [
    {
      id: String(character?.id ?? "ragnar"),
      name,
      role: "Protagonist",
      description: description ||
        "A bold, intelligent and curious hero whose destiny connects ancient magic with forgotten technology."
    },
    {
      id: "astra-guide",
      name: "Astra",
      role: "Ancient intelligence and guide",
      description: "A mysterious intelligence preserved inside an ancient star-forged archive. Astra can reveal fragments of forgotten history but does not fully understand the force awakening beyond the last gate."
    },
    {
      id: "the-hollow-king",
      name: "The Hollow King",
      role: "Mysterious antagonist",
      description: "An ancient presence concealed beyond the cosmic gate, able to communicate through echoes, visions and corrupted signals."
    }
  ];
}

function buildScenes({ characterName, durations }) {
  return [
    {
      heading: "EXT. THE BLACK GLASS DESERT - NIGHT",
      location: "The Black Glass Desert",
      timeOfDay: "Night",
      visualDescription: "A vast desert of black reflective crystal stretches beneath a violet sky. Broken towers rise from the dunes. A strange constellation moves against the direction of the stars.",
      action: `${characterName} follows a pulse of blue light across the desert. Beneath the glass, an enormous circular machine begins to glow. A symbol appears on the ground, matching a mark carried by the hero.`,
      dialogue: [
        {
          character: characterName,
          line: "The stars are moving. Something is calling me.",
          delivery: "Quietly, with controlled wonder."
        }
      ],
      cameraShots: [
        {
          shotType: "Extreme wide establishing shot",
          movement: "Slow aerial descent",
          visualPrompt: "A lone hero crossing an immense black glass desert beneath a moving violet starfield, cinematic fantasy science fiction atmosphere."
        },
        {
          shotType: "Close-up",
          movement: "Slow push-in",
          visualPrompt: "A mysterious blue symbol illuminating beneath the hero's hand on reflective black crystal."
        }
      ]
    },
    {
      heading: "INT. THE BURIED STAR TEMPLE - NIGHT",
      location: "The buried star temple",
      timeOfDay: "Night",
      visualDescription: "A colossal underground temple combines ancient stone architecture with metallic structures and dormant machines. Blue energy flows through engraved runes.",
      action: `${characterName} enters the central chamber. A circular archive rises from the floor. Symbols assemble into a floating map, revealing seven gates and one marked as the last.`,
      dialogue: [
        {
          character: characterName,
          line: "Who built a machine beneath an entire desert?",
          delivery: "Alert and curious."
        },
        {
          character: "Astra",
          line: "The question is not who built it. The question is why it has been waiting for you.",
          delivery: "Calm, ancient and slightly distorted."
        }
      ],
      cameraShots: [
        {
          shotType: "Wide interior shot",
          movement: "Slow cinematic pan",
          visualPrompt: "An immense buried temple blending ancient carved stone, futuristic machinery and glowing blue runes."
        },
        {
          shotType: "Medium shot",
          movement: "Orbit around the hero",
          visualPrompt: "The hero stands before a rising holographic star map inside an ancient technological temple."
        }
      ]
    },
    {
      heading: "INT. THE STAR ARCHIVE - CONTINUOUS",
      location: "The star archive",
      timeOfDay: "Timeless",
      visualDescription: "A floating archive surrounds the chamber with translucent constellations, rotating rings and fragments of ancient civilizations suspended in blue light.",
      action: "Astra appears as a luminous geometric figure. The archive projects a vision of a forgotten civilization that once connected distant worlds. The final gate begins to respond to the hero's presence.",
      dialogue: [
        {
          character: "Astra",
          line: "Seven gates once connected seven worlds. Six have fallen silent.",
          delivery: "Measured and solemn."
        },
        {
          character: characterName,
          line: "And the last one?",
          delivery: "Suspicious, but determined."
        },
        {
          character: "Astra",
          line: "It was never meant to be opened.",
          delivery: "With restrained fear."
        }
      ],
      cameraShots: [
        {
          shotType: "Medium close-up",
          movement: "Slow orbit",
          visualPrompt: "A luminous geometric intelligence forming from blue particles before the hero."
        },
        {
          shotType: "Extreme wide shot",
          movement: "Pull back through the archive",
          visualPrompt: "Seven enormous holographic gates floating in a cosmic archive, six dark and one slowly awakening."
        }
      ]
    },
    {
      heading: "EXT. THE SKY BRIDGE - NIGHT",
      location: "The sky bridge above the abyss",
      timeOfDay: "Night",
      visualDescription: "A narrow bridge of ancient metal and floating stone spans a bottomless abyss. Distant planets and fractured moons illuminate the horizon.",
      action: "The archive opens a route to the last gate. Mechanical sentinels awaken along the bridge. The hero must cross while the structure breaks apart. A pulse of energy reveals that the gate recognizes the hero as its key.",
      dialogue: [
        {
          character: characterName,
          line: "If this gate knows me, then someone knows what I am.",
          delivery: "Firm and focused."
        },
        {
          character: "Astra",
          line: "Keep moving. The bridge is remembering its original purpose.",
          delivery: "Urgent, controlled."
        }
      ],
      cameraShots: [
        {
          shotType: "Extreme wide action shot",
          movement: "Forward tracking shot",
          visualPrompt: "A lone hero crossing a broken floating bridge above a cosmic abyss as ancient mechanical sentinels awaken."
        },
        {
          shotType: "Dynamic close-up",
          movement: "Fast lateral tracking",
          visualPrompt: "Glowing energy runs across the hero's hand as ancient symbols react to their presence."
        },
        {
          shotType: "Low angle shot",
          movement: "Tilt upward",
          visualPrompt: "A colossal gate emerges beyond the bridge, surrounded by fragments of floating stone and blue cosmic energy."
        }
      ]
    },
    {
      heading: "INT. THE LAST GATE CHAMBER - TIME UNKNOWN",
      location: "The last gate chamber",
      timeOfDay: "Unknown",
      visualDescription: "A circular chamber floats outside ordinary space. Its walls display memories of worlds that no longer exist. At its center stands a sealed gate surrounded by dark metallic roots.",
      action: "The hero approaches the gate. A voice emerges from the darkness. The Hollow King reveals that the gates were not built to connect worlds, but to contain something beyond them. The seal begins to weaken.",
      dialogue: [
        {
          character: "The Hollow King",
          line: "At last, the key has returned.",
          delivery: "Deep, distant and unsettling."
        },
        {
          character: characterName,
          line: "Show yourself. What are you?",
          delivery: "Defiant and controlled."
        },
        {
          character: "The Hollow King",
          line: "I am what your worlds agreed to forget.",
          delivery: "Whispered with ancient menace."
        }
      ],
      cameraShots: [
        {
          shotType: "Symmetrical wide shot",
          movement: "Slow push toward the gate",
          visualPrompt: "A monumental sealed cosmic gate in a circular chamber beyond ordinary space, dark metallic roots surrounding it."
        },
        {
          shotType: "Extreme close-up",
          movement: "Slow focus pull",
          visualPrompt: "The gate's ancient symbols changing as an unseen intelligence speaks through the darkness."
        }
      ]
    },
    {
      heading: "EXT. THE EDGE OF THE UNKNOWN - DAWN",
      location: "The threshold of the last gate",
      timeOfDay: "Artificial dawn",
      visualDescription: "A new horizon appears beyond the gate. A vast unfamiliar world glows with distant floating cities, enormous celestial structures and a strange golden sun.",
      action: "The gate opens just enough to reveal the world beyond. Astra warns that the opening cannot be reversed. The hero steps toward the threshold as a shadow moves across the distant sky. The first journey is only beginning.",
      dialogue: [
        {
          character: "Astra",
          line: "Once you cross, every surviving world will know your name.",
          delivery: "Quietly, with concern."
        },
        {
          character: characterName,
          line: "Then let them know I have arrived.",
          delivery: "Confident and resolute."
        }
      ],
      cameraShots: [
        {
          shotType: "Over-the-shoulder wide shot",
          movement: "Slow forward dolly",
          visualPrompt: "The hero looks through an enormous open cosmic gate toward a breathtaking unknown fantasy science fiction world."
        },
        {
          shotType: "Final cinematic wide shot",
          movement: "Slow crane upward",
          visualPrompt: "A lone hero stands before a glowing cosmic threshold as a vast shadow crosses the alien sky, epic season-opening cliffhanger."
        }
      ]
    }
  ].map((scene, index) => ({
    sceneNumber: index + 1,
    ...scene,
    estimatedDurationSeconds: durations[index]
  }));
}

export function createDeterministicEpisodeScreenplay({
  task,
  context = null
} = {}) {
  if (!isObject(task) || !isObject(task.inputData)) {
    throw new Error("A valid deterministic screenplay task is required.");
  }

  const outline = task.inputData.outline;

  if (
    !isObject(outline) ||
    outline.documentType !== "episode_outline" ||
    outline.schemaVersion !== "1.1.0"
  ) {
    throw new Error("A valid episode outline is required.");
  }

  const productionLanguage = resolveTemplateLanguage(
    outline.language
  );

  const durationMinutes = readDuration(outline.durationMinutes);
  const character =
    context?.character ??
    outline.characterContext ??
    null;

  const characterRoster = buildCharacterRoster(character);
  const characterName = characterRoster[0].name;

  const durations = distributeDuration(
    durationMinutes * 60,
    [7, 17, 20, 27, 16, 13]
  );

  const screenplay = {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_template",
    title: "RAGNAR: THE LAST GATE — The Signal Beneath the Stars",
    topic: "A hero discovers that ancient cosmic gates were built to contain a forgotten force.",
    genre: "Epic Fantasy / Science Fiction",
    targetAudience: readText(outline.targetAudience, "Global audience", 200),
    language: productionLanguage,
    durationMinutes,
    logline: "When an ancient signal awakens beneath a forgotten desert, Ragnar discovers that the gates between worlds were built to imprison something beyond reality.",
    creativeDirection: {
      tone: "Epic, mysterious, emotionally grounded and cinematic.",
      style: "A distinctive fusion of ancient fantasy civilizations, cosmic science fiction, advanced forgotten technology and supernatural mystery.",
      continuityNotes: "Keep the protagonist's appearance, costume, voice and personality consistent across every scene. Astra must remain a luminous geometric intelligence. The Hollow King must remain mysterious and visually concealed. Blue energy and ancient star symbols are recurring visual motifs. This is a structured first draft and requires creative review."
    },
    characterRoster,
    scenes: buildScenes({
      characterName,
      durations
    }),
    createdBy: "scriptwriter",
    createdAt: new Date().toISOString()
  };

  if (JSON.stringify(screenplay).length > MAX_OUTPUT_LENGTH) {
    throw new Error("Deterministic screenplay exceeds the maximum output size.");
  }

  return screenplay;
}
