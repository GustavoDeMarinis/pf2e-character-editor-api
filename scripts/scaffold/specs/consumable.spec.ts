import { ModuleSpec } from "../generator";

/**
 * Example spec that mirrors ISSUE-02.10 (Consumables & Alchemical items).
 * Run:  npm run scaffold -- ./scripts/scaffold/specs/consumable.spec.ts --dry
 */
export const spec: ModuleSpec = {
  entity: "consumable",
  traits: true,
  conflictMessage: "A consumable with that name already exists",
  fields: [
    { name: "name", type: "string", required: true, filter: true },
    { name: "description", type: "string", required: true },
    { name: "category", type: "enum", enumName: "ConsumableCategory", required: true, filter: true },
    { name: "level", type: "integer", minimum: 0, filter: true, description: "Consumable Level" },
    { name: "price", type: "integer", minimum: 0, required: true, description: "Price in copper pieces (cp)" },
    { name: "bulk", type: "string", required: true },
    { name: "usage", type: "enum", enumName: "ItemUsage", required: true, filter: true },
    { name: "rarity", type: "enum", enumName: "Rarity", required: true, filter: true },
    { name: "activationText", type: "string", nullable: true },
    { name: "onsetText", type: "string", nullable: true },
    { name: "durationText", type: "string", nullable: true },
    { name: "savingThrowText", type: "string", nullable: true },
    { name: "damageText", type: "string", nullable: true },
    { name: "healingText", type: "string", nullable: true },
  ],
  fks: [{ field: "spellId", Model: "Spell", label: "Spell", nullable: true, filter: true }],
};

export default spec;
