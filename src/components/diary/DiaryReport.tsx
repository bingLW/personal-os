import type { DiaryAnalysisResultDto } from "@/modules/diary/dto";
import {
  DIARY_CONFIDENCE_LABELS,
  DIARY_EFFORT_LABELS,
  DIARY_OBSERVATION_KIND_LABELS,
  DIARY_OUTPUT_DOMAIN_LABELS,
} from "@/modules/diary/enums";

/**
 * 分析报告展示（纯展示组件，可在服务端与客户端复用）。
 *
 * 每条结论都附证据 ref 与局限说明，便于回查；不展示任何评分。
 */
export function DiaryReport({ result }: { result: DiaryAnalysisResultDto }) {
  return (
    <article className="space-y-6">
      <header className="space-y-1">
        <h2 className="text-ink text-lg font-semibold tracking-tight">{result.title}</h2>
        <p className="text-ink-muted text-sm leading-relaxed">{result.executiveSummary}</p>
      </header>

      {result.sections.length === 0 ? null : (
        <section className="space-y-3">
          <h3 className="text-ink text-sm font-semibold">分领域总结</h3>
          <ul className="space-y-3">
            {result.sections.map((section, index) => (
              <li key={`${section.domain}-${index}`} className="border-border rounded-md border p-3">
                <p className="text-ink text-sm font-medium">
                  {DIARY_OUTPUT_DOMAIN_LABELS[section.domain]}
                </p>
                <p className="text-ink-muted mt-1 text-sm leading-relaxed">{section.summary}</p>
                <EvidenceRefs refs={section.evidenceRefs} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.observations.length === 0 ? null : (
        <section className="space-y-3">
          <h3 className="text-ink text-sm font-semibold">观察与假设</h3>
          <ul className="space-y-3">
            {result.observations.map((observation, index) => (
              <li key={`${observation.claim}-${index}`} className="border-border rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bg-surface-muted text-ink-muted rounded px-1.5 py-0.5 text-xs">
                    {DIARY_OBSERVATION_KIND_LABELS[observation.kind]}
                  </span>
                  <span className="text-ink-subtle text-xs">
                    置信度 {DIARY_CONFIDENCE_LABELS[observation.confidence]}
                  </span>
                </div>
                <p className="text-ink mt-1.5 text-sm leading-relaxed">{observation.claim}</p>
                {observation.limitations === "" ? null : (
                  <p className="text-ink-subtle mt-1 text-xs leading-relaxed">
                    局限：{observation.limitations}
                  </p>
                )}
                <EvidenceRefs refs={observation.evidenceRefs} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.openLoops.length === 0 ? null : (
        <section className="space-y-2">
          <h3 className="text-ink text-sm font-semibold">开放事项</h3>
          <ul className="list-disc space-y-1 pl-5">
            {result.openLoops.map((loop, index) => (
              <li key={`${loop.item}-${index}`} className="text-ink-muted text-sm leading-relaxed">
                {loop.item}
                <EvidenceRefs refs={loop.evidenceRefs} inline />
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.suggestions.length === 0 ? null : (
        <section className="space-y-2">
          <h3 className="text-ink text-sm font-semibold">可执行建议</h3>
          <ul className="space-y-2">
            {result.suggestions.map((suggestion, index) => (
              <li key={`${suggestion.action}-${index}`} className="border-border rounded-md border p-3">
                <p className="text-ink text-sm font-medium">
                  {suggestion.action}
                  <span className="text-ink-subtle ml-2 text-xs font-normal">
                    成本 {DIARY_EFFORT_LABELS[suggestion.effort]}
                  </span>
                </p>
                <p className="text-ink-muted mt-1 text-sm leading-relaxed">{suggestion.rationale}</p>
                <EvidenceRefs refs={suggestion.evidenceRefs} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="border-border text-ink-subtle space-y-1 border-t pt-3 text-xs leading-relaxed">
        <p>
          覆盖：纳入 {result.coverage.includedMemoCount} 条日记；省略 {result.coverage.omittedCount} 条；
          {result.coverage.wasTruncated ? "内容已截断" : "未截断"}；分块 {result.coverage.chunkCount}。
        </p>
        {result.coverage.limitations.map((limitation) => (
          <p key={limitation}>{limitation}</p>
        ))}
      </footer>
    </article>
  );
}

function EvidenceRefs({ refs, inline = false }: { refs: readonly string[]; inline?: boolean }) {
  if (refs.length === 0) {
    return null;
  }
  return (
    <span className={inline ? "text-ink-subtle ml-2 text-xs" : "text-ink-subtle mt-2 block text-xs"}>
      证据：
      {refs.map((ref, index) => (
        <code
          key={`${ref}-${index}`}
          className="bg-surface-muted mr-1 rounded px-1 py-0.5 [overflow-wrap:anywhere]"
        >
          {ref}
        </code>
      ))}
    </span>
  );
}
