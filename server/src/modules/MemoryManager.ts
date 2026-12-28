import crypto from 'node:crypto';
import { DataRepository, PersonalMemoryItem } from '../db/repository.js';
import { nowIstIso } from '../utils/timezone.js';
import { validateNoProhibitedSecrets } from './UserPreferenceManager.js';

export class MemoryManager {
  constructor(private readonly repo: DataRepository) {}

  async remember(input: {
    ownerId: string;
    memoryKey: string;
    category: PersonalMemoryItem['category'];
    value: unknown;
    consentGiven: boolean;
  }): Promise<PersonalMemoryItem> {
    if (!input.consentGiven) {
      throw new Error('Explicit user consent is required before saving personal memory.');
    }
    validateNoProhibitedSecrets(input.value);

    const item: PersonalMemoryItem = {
      id: crypto.randomUUID(),
      ownerId: input.ownerId,
      memoryKey: input.memoryKey,
      category: input.category,
      value: input.value,
      consentGiven: true,
      updatedAt: nowIstIso(),
    };
    await this.repo.upsertMemory(item);
    return item;
  }

  async getAll(ownerId: string): Promise<PersonalMemoryItem[]> {
    return this.repo.listMemory(ownerId);
  }

  async forget(ownerId: string, memoryKey: string): Promise<boolean> {
    return this.repo.deleteMemory(ownerId, memoryKey);
  }

  async getSummaryForAgent(ownerId: string): Promise<Record<string, unknown>> {
    const items = await this.repo.listMemory(ownerId);
    const out: Record<string, unknown> = {};
    for (const item of items) {
      out[item.memoryKey] = item.value;
    }
    return out;
  }
}
