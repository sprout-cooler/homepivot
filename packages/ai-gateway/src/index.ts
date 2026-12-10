export interface DraftRequest {
  text: string;
}

export interface DraftRule {
  name: string;
  condition: { entityId: string; operator: "eq" | "neq" | "gt" | "lt"; value: string | number };
  action: { entityId: string; service: string; params: Record<string, unknown> };
}

export class AiGateway {
  async draftRule(_request: DraftRequest): Promise<DraftRule | null> {
    return null;
  }
}
