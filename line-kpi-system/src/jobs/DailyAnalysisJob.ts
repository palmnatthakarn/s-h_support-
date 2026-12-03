import { Types } from 'mongoose';
import { Conversation } from '../models/Conversation';
import { Employee } from '../models/Employee';
import { CustomerGroup } from '../models/CustomerGroup';
import { DailyIssue } from '../models/DailyIssue';
import { DailyReport, IEmployeeBreakdown, IIssueCategorySummary } from '../models/DailyReport';
import { IssueCategoryMaster } from '../models/IssueCategoryMaster';
import { Message } from '../models/Message';
import { aiRouter } from '../services/ai';
import { MasterCategoryHint } from '../services/ai/AiAdapter';
import { ConversationCategoryResult, ConversationInput } from './prompts/dailyAnalysis';

export interface ExternalDailyAnalysisItem {
  conversationId: string;
  category: string;
  summary: string;
  startedAt?: string;
  endedAt?: string;
}

export interface SubmitDailyReportInput {
  date: string;
  aiProvider?: string;
  aiModel?: string;
  results: ExternalDailyAnalysisItem[];
}

export interface SubmitDailyReportResult {
  ok: true;
  date: string;
  issueCount: number;
  updatedConversations: number;
  totalConversations: number;
  ignoredConversationIds: string[];
  report: unknown;
}

function resolveIssueTime(dateStr: string, raw: string | undefined, fallback: Date): Date {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const hmMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (hmMatch) {
    const hh = hmMatch[1].padStart(2, '0');
    const mm = hmMatch[2];
    const ss = hmMatch[3] ?? '00';
    const d = new Date(`${dateStr}T${hh}:${mm}:${ss}.000+07:00`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function extractEmployeeObjectIds(
  refs: Array<{ _id: Types.ObjectId } | Types.ObjectId> | undefined
): Types.ObjectId[] {
  return (refs ?? []).map((ref) =>
    typeof ref === 'object' && '_id' in ref ? ref._id : ref
  );
}

interface EmployeeMessageStamp {
  employeeId?: Types.ObjectId;
  timestamp: Date;
}

function resolveIssueEmployees(
  empMsgs: EmployeeMessageStamp[],
  startedAt: Date,
  lastMessageAt: Date,
  fallbackEmpIds: Types.ObjectId[]
): Types.ObjectId[] {
  if (empMsgs.length === 0) return fallbackEmpIds;
  const startMs = startedAt.getTime() - 60_000;
  const endMs = lastMessageAt.getTime() + 60_000;
  const seen = new Map<string, Types.ObjectId>();
  for (const m of empMsgs) {
    if (!m.employeeId) continue;
    const t = new Date(m.timestamp).getTime();
    if (t >= startMs && t <= endMs) {
      seen.set(m.employeeId.toString(), m.employeeId);
    }
  }
  return seen.size > 0 ? [...seen.values()] : fallbackEmpIds;
}

function incrementEmployeeJobCounts(
  map: Map<string, number>,
  empIds: Types.ObjectId[]
): void {
  const unique = new Set(empIds.map((id) => id.toString()));
  for (const id of unique) {
    map.set(id, (map.get(id) ?? 0) + 1);
  }
}

function sortEmployeeBreakdown(list: IEmployeeBreakdown[]): IEmployeeBreakdown[] {
  return list.sort(
    (a, b) => (b.jobCount ?? 0) - (a.jobCount ?? 0) || b.messageCount - a.messageCount
  );
}

// ---- Static run state (in-memory, for progress tracking) ----
export interface DailyAnalysisRunState {
  date: string;
  status: 'idle' | 'running' | 'complete' | 'failed';
  totalGroups: number;
  processedGroups: number;
  startedAt?: string;
  completedAt?: string;
  error?: string;
}

let runState: DailyAnalysisRunState = {
  date: '',
  status: 'idle',
  totalGroups: 0,
  processedGroups: 0,
};

export function getRunState(): DailyAnalysisRunState {
  return { ...runState };
}

export class DailyAnalysisJob {
  /**
   * Main entry point. Analyzes all conversations for a given date.
   * @param targetDate  date string YYYY-MM-DD (defaults to yesterday)
   * @param force       re-process even if DailyReport already exists
   */
  async runForDate(targetDate?: string, force = false): Promise<void> {
    if (runState.status === 'running') {
      console.log('[DailyAnalysisJob] Already running — skipping');
      return;
    }

    const date = targetDate ?? this.yesterday();
    const dateStart = new Date(`${date}T00:00:00.000+07:00`);
    const dateEnd   = new Date(`${date}T23:59:59.999+07:00`);

    runState = {
      date,
      status: 'running',
      totalGroups: 0,
      processedGroups: 0,
      startedAt: new Date().toISOString(),
    };

    try {
      // Upsert DailyReport as pending
      await DailyReport.findOneAndUpdate(
        { date: dateStart },
        {
          $set: {
            date: dateStart,
            status: 'pending',
            processedGroups: 0,
          },
        },
        { upsert: true, new: true }
      );

      // Pre-filter: only groups that have conversations on this date
      const groupIds: Types.ObjectId[] = await Conversation.distinct('customerGroupId', {
        date: { $gte: dateStart, $lte: dateEnd },
      });

      if (groupIds.length === 0) {
        console.log(`[DailyAnalysisJob] No conversations found for ${date}`);
        await DailyReport.findOneAndUpdate(
          { date: dateStart },
          { $set: { status: 'complete', groupCount: 0, jobCount: 0, generatedAt: new Date() } }
        );
        runState = { ...runState, status: 'complete', completedAt: new Date().toISOString() };
        return;
      }

      runState.totalGroups = groupIds.length;
      await DailyReport.findOneAndUpdate(
        { date: dateStart },
        { $set: { totalGroups: groupIds.length } }
      );

      // Load category hints (active only)
      const masterDocs = await IssueCategoryMaster.find({ isActive: true }).lean();
      const masterCategories: MasterCategoryHint[] = masterDocs.map((m) => ({
        name: m.name,
        description: m.description,
        keywords: m.keywords,
      }));

      // Clear previous per-issue records for this date before re-generating
      await DailyIssue.deleteMany({ date: { $gte: dateStart, $lte: dateEnd } });

      // Accumulators for DailyReport summary
      let totalJobCount = 0;
      let totalMessages = 0;
      let totalCustomerMessages = 0;
      let totalEmployeeMessages = 0;
      const employeeMessageMap = new Map<string, { name: string; count: number }>();
      const employeeJobCountMap = new Map<string, number>();
      const categoryCountMap = new Map<string, number>();

      for (const groupId of groupIds) {
        try {
          await this.processGroup({
            groupId,
            date,
            dateStart,
            dateEnd,
            masterCategories,
            force,
            employeeMessageMap,
            employeeJobCountMap,
            categoryCountMap,
            onCounts: (jobs, msgs, custMsgs, empMsgs) => {
              totalJobCount += jobs;
              totalMessages += msgs;
              totalCustomerMessages += custMsgs;
              totalEmployeeMessages += empMsgs;
            },
          });
        } catch (err) {
          console.error(`[DailyAnalysisJob] Error processing group ${groupId}:`, err);
        }

        runState.processedGroups++;
        await DailyReport.findOneAndUpdate(
          { date: dateStart },
          { $set: { processedGroups: runState.processedGroups } }
        );
      }

      // Build final summary arrays
      const allEmpIds = new Set<string>([
        ...employeeMessageMap.keys(),
        ...employeeJobCountMap.keys(),
      ]);
      const missingNameIds = [...allEmpIds].filter((id) => !employeeMessageMap.has(id));
      const missingEmpDocs = missingNameIds.length > 0
        ? await Employee.find({ _id: { $in: missingNameIds } }, 'name').lean()
        : [];
      const missingEmpNameMap = new Map(missingEmpDocs.map((e) => [e._id.toString(), e.name]));

      const employeeBreakdown: IEmployeeBreakdown[] = [];
      for (const empIdStr of allEmpIds) {
        const msgEntry = employeeMessageMap.get(empIdStr);
        employeeBreakdown.push({
          employeeId: new Types.ObjectId(empIdStr),
          employeeName: msgEntry?.name ?? missingEmpNameMap.get(empIdStr) ?? empIdStr,
          messageCount: msgEntry?.count ?? 0,
          jobCount: employeeJobCountMap.get(empIdStr) ?? 0,
        });
      }
      sortEmployeeBreakdown(employeeBreakdown);

      const issueCategorySummary: IIssueCategorySummary[] = [];
      for (const [category, count] of categoryCountMap) {
        issueCategorySummary.push({ category, count });
      }
      issueCategorySummary.sort((a, b) => b.count - a.count);

      await DailyReport.findOneAndUpdate(
        { date: dateStart },
        {
          $set: {
            status: 'complete',
            groupCount: groupIds.length,
            jobCount: totalJobCount,
            totalMessages,
            customerMessages: totalCustomerMessages,
            employeeMessages: totalEmployeeMessages,
            employeeBreakdown,
            issueCategorySummary,
            processedGroups: groupIds.length,
            generatedAt: new Date(),
          },
        }
      );

      runState = {
        ...runState,
        status: 'complete',
        totalGroups: groupIds.length,
        processedGroups: groupIds.length,
        completedAt: new Date().toISOString(),
      };
      console.log(`[DailyAnalysisJob] Completed for ${date}: ${totalJobCount} conversations across ${groupIds.length} groups`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[DailyAnalysisJob] Fatal error:', err);
      runState = { ...runState, status: 'failed', completedAt: new Date().toISOString(), error: msg };
      const dateStart2 = new Date(`${date}T00:00:00.000Z`);
      await DailyReport.findOneAndUpdate(
        { date: dateStart2 },
        { $set: { status: 'failed' } }
      ).catch(() => {});
    }
  }

  /** Alias: runs for yesterday (used by cron) */
  async run(): Promise<void> {
    return this.runForDate(this.yesterday());
  }

  /**
   * Accepts pre-analyzed category + summary items from an external agent,
   * updates each Conversation, computes real totals from DB, and upserts DailyReport.
   */
  async submitExternalResults(input: SubmitDailyReportInput): Promise<SubmitDailyReportResult> {
    const dateStart = new Date(`${input.date}T00:00:00.000+07:00`);
    const dateEnd   = new Date(`${input.date}T23:59:59.999+07:00`);

    const conversations = await Conversation.find({
      date: { $gte: dateStart, $lte: dateEnd },
    })
      .populate<{ participantEmployeeIds: Array<{ _id: Types.ObjectId; name: string }> }>(
        'participantEmployeeIds',
        'name'
      )
      .lean();

    const resultsByConv = new Map<string, ExternalDailyAnalysisItem[]>();
    for (const item of input.results) {
      const list = resultsByConv.get(item.conversationId);
      if (list) {
        list.push(item);
      } else {
        resultsByConv.set(item.conversationId, [item]);
      }
    }

    const matchedIds = new Set<string>();
    const groupIds = new Set<string>();
    const categoryCountMap = new Map<string, number>();
    const employeeJobCountMap = new Map<string, number>();
    const issuesToInsert: Array<Record<string, unknown>> = [];

    let updatedConversations = 0;
    let totalMessages = 0;
    let customerMessages = 0;
    let employeeMessages = 0;

    for (const conv of conversations) {
      const convId = conv._id.toString();
      groupIds.add(conv.customerGroupId.toString());

      totalMessages += conv.messageCount ?? 0;
      customerMessages += conv.customerMessageCount ?? 0;
      employeeMessages += conv.employeeMessageCount ?? 0;

      const empObjectIds = extractEmployeeObjectIds(conv.participantEmployeeIds);
      const submittedItems = resultsByConv.get(convId);

      if (submittedItems && submittedItems.length > 0) {
        matchedIds.add(convId);
        const firstCat = submittedItems[0].category.trim() || 'ปัญหาทั่วไป';
        const firstSummary = submittedItems[0].summary.trim();

        const updateFields: Record<string, unknown> = {
          issueCategory: firstCat,
          issueSummary: firstSummary,
        };

        if (!conv.transcript || conv.transcript.length === 0) {
          const msgs = await Message.find({ conversationId: conv._id })
            .sort({ timestamp: 1 })
            .lean();
          if (msgs.length > 0) {
            updateFields['transcript'] = msgs.map((m) => ({
              senderDisplayName: m.senderDisplayName,
              senderType: m.senderType,
              textContent: m.textContent,
              messageType: m.messageType,
              timestamp: m.timestamp,
            }));
          }
        }

        await Conversation.updateOne({ _id: conv._id }, { $set: updateFields });
        updatedConversations++;

        const empMsgStamps: EmployeeMessageStamp[] = submittedItems.length > 1
          ? await Message.find(
              { conversationId: conv._id, senderType: 'employee', employeeId: { $ne: null } },
              'employeeId timestamp'
            ).lean()
          : [];

        for (const item of submittedItems) {
          const cat = item.category.trim() || 'ปัญหาทั่วไป';
          const summary = item.summary.trim();
          const issueStartedAt = resolveIssueTime(input.date, item.startedAt, conv.startedAt);
          const issueEndedAt = resolveIssueTime(input.date, item.endedAt, conv.lastMessageAt);
          const issueEmpIds = resolveIssueEmployees(
            empMsgStamps,
            issueStartedAt,
            issueEndedAt,
            empObjectIds
          );
          incrementEmployeeJobCounts(employeeJobCountMap, issueEmpIds);
          issuesToInsert.push({
            date: dateStart,
            customerGroupId: conv.customerGroupId,
            conversationId: conv._id,
            issueCategory: cat,
            issueSummary: summary,
            startedAt: issueStartedAt,
            lastMessageAt: issueEndedAt,
            participantEmployeeIds: issueEmpIds,
            avgResponseMs: conv.avgResponseMs,
            source: 'external',
          });
          categoryCountMap.set(cat, (categoryCountMap.get(cat) ?? 0) + 1);
        }
      } else {
        const existingCat = conv.issueCategory?.trim() || 'ปัญหาทั่วไป';
        incrementEmployeeJobCounts(employeeJobCountMap, empObjectIds);
        issuesToInsert.push({
          date: dateStart,
          customerGroupId: conv.customerGroupId,
          conversationId: conv._id,
          issueCategory: existingCat,
          issueSummary: conv.issueSummary ?? '',
          startedAt: conv.startedAt,
          lastMessageAt: conv.lastMessageAt,
          participantEmployeeIds: empObjectIds,
          avgResponseMs: conv.avgResponseMs,
          source: 'external',
        });
        categoryCountMap.set(existingCat, (categoryCountMap.get(existingCat) ?? 0) + 1);
      }
    }

    await DailyIssue.deleteMany({ date: { $gte: dateStart, $lte: dateEnd } });
    if (issuesToInsert.length > 0) {
      await DailyIssue.insertMany(issuesToInsert);
    }

    const ignoredConversationIds: string[] = [];
    for (const item of input.results) {
      if (!matchedIds.has(item.conversationId)) {
        ignoredConversationIds.push(item.conversationId);
      }
    }

    const employeeBreakdown = await this.computeEmployeeBreakdown(conversations, employeeJobCountMap);

    const issueCategorySummary: IIssueCategorySummary[] = [];
    for (const [category, count] of categoryCountMap) {
      issueCategorySummary.push({ category, count });
    }
    issueCategorySummary.sort((a, b) => b.count - a.count);

    const groupCount = groupIds.size;
    const aiProvider = input.aiProvider?.trim() || 'external-agent';
    const aiModel = input.aiModel?.trim() || undefined;

    const setFields: Record<string, unknown> = {
      date: dateStart,
      status: 'complete',
      groupCount,
      jobCount: issuesToInsert.length,
      totalMessages,
      customerMessages,
      employeeMessages,
      employeeBreakdown,
      issueCategorySummary,
      totalGroups: groupCount,
      processedGroups: groupCount,
      aiProvider,
      generatedAt: new Date(),
    };
    if (aiModel) {
      setFields['aiModel'] = aiModel;
    }

    const unsetFields: Record<string, string> = { requestedAt: '' };
    if (!aiModel) {
      unsetFields['aiModel'] = '';
    }
    const updateDoc: Record<string, unknown> = { $set: setFields, $unset: unsetFields };

    const report = await DailyReport.findOneAndUpdate(
      { date: dateStart },
      updateDoc,
      { upsert: true, new: true }
    ).lean();

    return {
      ok: true,
      date: input.date,
      issueCount: issuesToInsert.length,
      updatedConversations,
      totalConversations: conversations.length,
      ignoredConversationIds,
      report,
    };
  }

  private async computeEmployeeBreakdown(
    conversations: Array<{
      _id: Types.ObjectId;
      employeeMessageCount?: number;
      participantEmployeeIds?: Array<{ _id: Types.ObjectId; name: string } | Types.ObjectId>;
    }>,
    employeeJobCountMap: Map<string, number>
  ): Promise<IEmployeeBreakdown[]> {
    if (conversations.length === 0) return [];

    const convIds = conversations.map((c) => c._id);
    const aggRows = await Message.aggregate<{ _id: Types.ObjectId; messageCount: number }>([
      {
        $match: {
          conversationId: { $in: convIds },
          senderType: 'employee',
          employeeId: { $ne: null },
        },
      },
      { $group: { _id: '$employeeId', messageCount: { $sum: 1 } } },
    ]);

    if (aggRows.length > 0 || employeeJobCountMap.size > 0) {
      const msgCountMap = new Map<string, number>(
        aggRows.map((row) => [row._id.toString(), row.messageCount])
      );
      const allEmpIds = new Set<string>([
        ...msgCountMap.keys(),
        ...employeeJobCountMap.keys(),
      ]);
      const employees = allEmpIds.size > 0
        ? await Employee.find({ _id: { $in: [...allEmpIds] } }, 'name').lean()
        : [];
      const empNameMap = new Map(employees.map((e) => [e._id.toString(), e.name]));

      const breakdown: IEmployeeBreakdown[] = [];
      for (const empIdStr of allEmpIds) {
        breakdown.push({
          employeeId: new Types.ObjectId(empIdStr),
          employeeName: empNameMap.get(empIdStr) ?? empIdStr,
          messageCount: msgCountMap.get(empIdStr) ?? 0,
          jobCount: employeeJobCountMap.get(empIdStr) ?? 0,
        });
      }
      return sortEmployeeBreakdown(breakdown);
    }

    // Fallback if Message rows were already cleaned up and job map is empty
    const fallbackMap = new Map<string, { name: string; count: number }>();
    for (const conv of conversations) {
      for (const empRef of conv.participantEmployeeIds ?? []) {
        const empId = typeof empRef === 'object' && '_id' in empRef
          ? empRef._id.toString()
          : String(empRef);
        const empName = typeof empRef === 'object' && 'name' in empRef && empRef.name
          ? empRef.name
          : empId;
        const existing = fallbackMap.get(empId);
        if (existing) {
          existing.count += conv.employeeMessageCount ?? 0;
        } else {
          fallbackMap.set(empId, { name: empName, count: conv.employeeMessageCount ?? 0 });
        }
      }
    }

    const breakdown: IEmployeeBreakdown[] = [];
    for (const [empIdStr, { name, count }] of fallbackMap) {
      breakdown.push({
        employeeId: new Types.ObjectId(empIdStr),
        employeeName: name,
        messageCount: count,
        jobCount: employeeJobCountMap.get(empIdStr) ?? 0,
      });
    }
    return sortEmployeeBreakdown(breakdown);
  }

  private yesterday(): string {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  }

  private async processGroup(opts: {
    groupId: Types.ObjectId;
    date: string;
    dateStart: Date;
    dateEnd: Date;
    masterCategories: MasterCategoryHint[];
    force: boolean;
    employeeMessageMap: Map<string, { name: string; count: number }>;
    employeeJobCountMap: Map<string, number>;
    categoryCountMap: Map<string, number>;
    onCounts: (jobs: number, msgs: number, custMsgs: number, empMsgs: number) => void;
  }): Promise<void> {
    const {
      groupId, date, dateStart, dateEnd, masterCategories,
      employeeMessageMap, employeeJobCountMap, categoryCountMap, onCounts,
    } = opts;

    // Load group name
    const group = await CustomerGroup.findById(groupId).lean();
    const groupName = group?.name ?? String(groupId);

    // Load conversations for this group on this date
    const conversations = await Conversation.find({
      customerGroupId: groupId,
      date: { $gte: dateStart, $lte: dateEnd },
    })
      .populate<{ participantEmployeeIds: { _id: Types.ObjectId; name: string }[] }>(
        'participantEmployeeIds',
        'name'
      )
      .lean();

    if (conversations.length === 0) return;

    // Load all employees for name lookup
    const allEmpIds = new Set<string>();
    for (const conv of conversations) {
      for (const emp of conv.participantEmployeeIds as unknown as { _id: Types.ObjectId; name: string }[]) {
        allEmpIds.add(emp._id.toString());
      }
    }
    const employees = allEmpIds.size > 0
      ? await Employee.find({ _id: { $in: [...allEmpIds] } }, 'name').lean()
      : [];
    const empNameMap = new Map(employees.map((e) => [e._id.toString(), e.name]));

    // Accumulate employee message counts
    for (const conv of conversations) {
      // conv.participantEmployeeIds after populate is an array of objects
      const empIds = conv.participantEmployeeIds as unknown as Array<{ _id: Types.ObjectId; name: string } | Types.ObjectId>;
      for (const empRef of empIds) {
        const empId = typeof empRef === 'object' && '_id' in empRef
          ? empRef._id.toString()
          : String(empRef);
        const empName = (typeof empRef === 'object' && 'name' in empRef && empRef.name)
          ? empRef.name
          : empNameMap.get(empId) ?? empId;
        const existing = employeeMessageMap.get(empId);
        if (existing) {
          existing.count += conv.employeeMessageCount ?? 0;
        } else {
          employeeMessageMap.set(empId, { name: empName, count: conv.employeeMessageCount ?? 0 });
        }
      }
    }

    // Build conversation inputs for AI (fetch real messages from DB + save to transcript)
    const convInputs: ConversationInput[] = await Promise.all(
      conversations.map(async (conv) => {
        const startTime = new Date(conv.startedAt).toLocaleTimeString('th-TH', {
          hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok',
        });
        const endTime = new Date(conv.lastMessageAt).toLocaleTimeString('th-TH', {
          hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok',
        });

        // Use saved transcript if already populated, otherwise fetch from Message collection
        type TranscriptEntry = { senderDisplayName: string; senderType: string; textContent?: string; messageType: string; timestamp: Date };
        let transcriptLines: TranscriptEntry[];
        if (conv.transcript && conv.transcript.length > 0) {
          transcriptLines = conv.transcript as TranscriptEntry[];
        } else {
          const msgs = await Message.find({ conversationId: conv._id })
            .sort({ timestamp: 1 })
            .lean();
          transcriptLines = msgs.map((m) => ({
            senderDisplayName: m.senderDisplayName,
            senderType: m.senderType,
            textContent: m.textContent,
            messageType: m.messageType,
            timestamp: m.timestamp,
          }));
          // Save transcript into Conversation so it survives future Message collection cleanup
          if (transcriptLines.length > 0) {
            await Conversation.updateOne(
              { _id: conv._id },
              { $set: { transcript: transcriptLines } }
            );
          }
        }

        const lines = transcriptLines
          .map((t) => `[${t.senderDisplayName}] ${t.textContent ?? `(${t.messageType})`}`)
          .join('\n');
        return {
          conversationId: conv._id.toString(),
          startedAt: startTime,
          endedAt: endTime,
          messages: lines || '(ไม่มีข้อความ)',
        };
      })
    );

    // Call AI — batch analysis for this group
    let aiResults: ConversationCategoryResult[] = [];
    try {
      const { result } = await aiRouter.callWithFailover(
        'issueAnalysis',
        async (adapter) => adapter.analyzeDailyConversations({
          groupName,
          date,
          conversations: convInputs,
          masterCategories,
        })
      );
      aiResults = result;
    } catch (err) {
      console.error(`[DailyAnalysisJob] AI error for group ${groupName}:`, err);
      // Continue without category data
    }

    // Group results by conversationId (1 conversation can yield multiple issues)
    const resultsByConv = new Map<string, ConversationCategoryResult[]>();
    for (const r of aiResults) {
      const list = resultsByConv.get(r.conversationId);
      if (list) {
        list.push(r);
      } else {
        resultsByConv.set(r.conversationId, [r]);
      }
    }

    const issuesToInsert: Array<Record<string, unknown>> = [];

    // Update each conversation and build DailyIssue records
    for (const conv of conversations) {
      const empObjectIds = extractEmployeeObjectIds(
        conv.participantEmployeeIds as unknown as Array<{ _id: Types.ObjectId } | Types.ObjectId>
      );
      const aiItems = resultsByConv.get(conv._id.toString());

      if (aiItems && aiItems.length > 0) {
        const firstCat = aiItems[0].category?.trim() || 'ปัญหาทั่วไป';
        const firstSummary = aiItems[0].summary?.trim() ?? '';
        await Conversation.updateOne(
          { _id: conv._id },
          { $set: { issueCategory: firstCat, issueSummary: firstSummary } }
        );
        const empMsgStamps: EmployeeMessageStamp[] = aiItems.length > 1
          ? await Message.find(
              { conversationId: conv._id, senderType: 'employee', employeeId: { $ne: null } },
              'employeeId timestamp'
            ).lean()
          : [];
        for (const item of aiItems) {
          const cat = item.category?.trim() || 'ปัญหาทั่วไป';
          const issueStartedAt = resolveIssueTime(date, item.startedAt, conv.startedAt);
          const issueEndedAt = resolveIssueTime(date, item.endedAt, conv.lastMessageAt);
          const issueEmpIds = resolveIssueEmployees(
            empMsgStamps,
            issueStartedAt,
            issueEndedAt,
            empObjectIds
          );
          incrementEmployeeJobCounts(employeeJobCountMap, issueEmpIds);
          issuesToInsert.push({
            date: dateStart,
            customerGroupId: conv.customerGroupId,
            conversationId: conv._id,
            issueCategory: cat,
            issueSummary: item.summary?.trim() ?? '',
            startedAt: issueStartedAt,
            lastMessageAt: issueEndedAt,
            participantEmployeeIds: issueEmpIds,
            avgResponseMs: conv.avgResponseMs,
            source: 'internal',
          });
          categoryCountMap.set(cat, (categoryCountMap.get(cat) ?? 0) + 1);
        }
      } else {
        // No category from AI — mark as general
        await Conversation.updateOne(
          { _id: conv._id },
          { $set: { issueCategory: 'ปัญหาทั่วไป' } }
        );
        incrementEmployeeJobCounts(employeeJobCountMap, empObjectIds);
        issuesToInsert.push({
          date: dateStart,
          customerGroupId: conv.customerGroupId,
          conversationId: conv._id,
          issueCategory: 'ปัญหาทั่วไป',
          issueSummary: conv.issueSummary ?? '',
          startedAt: conv.startedAt,
          lastMessageAt: conv.lastMessageAt,
          participantEmployeeIds: empObjectIds,
          avgResponseMs: conv.avgResponseMs,
          source: 'internal',
        });
        categoryCountMap.set('ปัญหาทั่วไป', (categoryCountMap.get('ปัญหาทั่วไป') ?? 0) + 1);
      }
    }

    if (issuesToInsert.length > 0) {
      await DailyIssue.insertMany(issuesToInsert);
    }

    // Report counts back (job count = actual issues created)
    const totalConvMsgs = conversations.reduce((s, c) => s + (c.messageCount ?? 0), 0);
    const totalCustMsgs = conversations.reduce((s, c) => s + (c.customerMessageCount ?? 0), 0);
    const totalEmpMsgs = conversations.reduce((s, c) => s + (c.employeeMessageCount ?? 0), 0);
    onCounts(issuesToInsert.length, totalConvMsgs, totalCustMsgs, totalEmpMsgs);

    console.log(`[DailyAnalysisJob] Group "${groupName}": ${conversations.length} conversations -> ${issuesToInsert.length} issues`);
  }
}
