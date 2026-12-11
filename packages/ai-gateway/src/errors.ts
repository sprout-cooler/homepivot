export type AiGatewayErrorCode =
  | "AI_NOT_CONFIGURED"
  | "AI_UNKNOWN_PROVIDER"
  | "AI_EMPTY_DESCRIPTION"
  | "AI_REQUEST_FAILED"
  | "AI_INVALID_RESPONSE"
  | "AI_INVALID_DRAFT"
  | "AI_UNKNOWN_ENTITY"
  | "AI_UNSUPPORTED_SERVICE";

/**
 * 网关内的可预期错误。调用方可以按 code 区分：
 * · AI_NOT_CONFIGURED / AI_UNKNOWN_PROVIDER：配置问题
 * · AI_EMPTY_DESCRIPTION / AI_INVALID_DRAFT / AI_UNKNOWN_ENTITY / AI_UNSUPPORTED_SERVICE：草稿不合规
 * · AI_REQUEST_FAILED / AI_INVALID_RESPONSE：上游模型服务问题
 */
export class AiGatewayError extends Error {
  readonly code: AiGatewayErrorCode;

  constructor(code: AiGatewayErrorCode, message: string) {
    super(message);
    this.name = "AiGatewayError";
    this.code = code;
  }
}
