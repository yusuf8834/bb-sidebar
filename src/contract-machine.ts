import { z } from "zod";
import { MACHINE_ICON_NAMES } from "./machine-appearance-values";

const nullableHexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((value) => value.toLowerCase())
  .nullable();

const nullableMachineIconSchema = z.enum(MACHINE_ICON_NAMES).nullable();

export const machineAppearanceRpcContract = {
  listMachines: {
    input: z.object({}).strict(),
    output: z
      .object({
        hosts: z.array(z.object({ id: z.string(), name: z.string() }).strict()),
        serverHostId: z.string().nullable().optional(),
      })
      .strict(),
  },
  getMachineAppearances: {
    input: z.object({}).strict(),
    output: z.object({
      machines: z.record(z.string(), z.object({ color: z.string().nullable(), icon: nullableMachineIconSchema })),
    }),
  },
  setMachineAppearance: {
    input: z
      .object({
        hostId: z.string().trim().min(1),
        color: nullableHexColorSchema,
        icon: nullableMachineIconSchema,
      })
      .strict(),
    output: z.object({ ok: z.boolean() }),
  },
} as const;
