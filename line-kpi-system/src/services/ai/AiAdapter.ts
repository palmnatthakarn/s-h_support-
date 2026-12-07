import { ConversationInput, ConversationCategoryResult } from '../../jobs/prompts/dailyAnalysis';

export interface MasterCategoryHint {
  name: string;
  description?: string;
  keywords?: string[];
}

export interface DailyConversationAnalysisParams {
  groupName: string;
  date: string;
  conversations: ConversationInput[];
  masterCategories?: MasterCategoryHint[];
}

export interface AdapterConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface CompleteOptions {
  maxTokens?: number;
  temperature?: number;
}

export interface CompleteResult {
  content: string;
  promptTokens: number;
  completionTokens: number;
}

export type AiTaskName = 'issueAnalysis' | 'taskTriage';

export interface AiAdapter {
  analyzeDailyConversations(params: DailyConversationAnalysisParams): Promise<ConversationCategoryResult[]>;
  /** One prompt → text, for short structured jobs (task triage). */
  complete(prompt: string, opts?: CompleteOptions): Promise<CompleteResult>;
}
