'use client';
import { useState } from 'react';
import { Search, LoaderCircle, CircleAlert, Database } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { searchKnowledge, type RetrievalSearchResponse } from '@/lib/tenant/client';
import { getApiErrorMessage } from '@/lib/auth/client';

export function RetrievalInspector() {
  const [query, setQuery] = useState(''); const [result, setResult] = useState<RetrievalSearchResponse | null>(null);
  const [strategy, setStrategy] = useState<'hybrid' | 'reranked'>('reranked');
  const [kind, setKind] = useState(''); const [category, setCategory] = useState(''); const [availability, setAvailability] = useState('');
  const search = useMutation({ mutationFn: () => searchKnowledge({ query, limit: strategy === 'reranked' ? 3 : 5, exact_match: true, strategy,
    filters: Object.fromEntries(Object.entries({ knowledge_kind: kind, category, availability }).filter(([, value]) => value)) }), onSuccess: setResult });
  return <Card><CardHeader><CardTitle>Retrieval inspector</CardTitle><CardDescription>Preview ranked published evidence without generating an answer.</CardDescription></CardHeader><CardContent className="space-y-4">
    <div role="group" aria-label="Retrieval strategy" className="inline-flex rounded-md border p-0.5"><Button type="button" size="sm" variant={strategy === 'hybrid' ? 'default' : 'ghost'} onClick={() => setStrategy('hybrid')}>Hybrid</Button><Button type="button" size="sm" variant={strategy === 'reranked' ? 'default' : 'ghost'} onClick={() => setStrategy('reranked')}>Reranked</Button></div>
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (query.trim()) search.mutate(); }}><div className="flex flex-col gap-2 sm:flex-row"><Input aria-label="Retrieval query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ask about a product, FAQ or policy" maxLength={2000} /><Button type="submit" disabled={!query.trim() || search.isPending}><Search className="size-4" />Search</Button></div><div className="grid gap-2 sm:grid-cols-3"><select aria-label="Knowledge type" value={kind} onChange={(event) => setKind(event.target.value)} className="h-9 rounded-md border bg-background px-3 text-xs"><option value="">All knowledge types</option><option value="product">Products</option><option value="faq">FAQs</option><option value="policy">Policies</option><option value="article">Articles</option></select><Input aria-label="Category filter" value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Category" maxLength={200} /><Input aria-label="Availability filter" value={availability} onChange={(event) => setAvailability(event.target.value)} placeholder="Availability" maxLength={100} /></div></form>
    {search.isPending && <div className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Searching published knowledge...</div>}
    {search.isError && <div role="alert" className="flex items-center gap-2 text-xs text-danger"><CircleAlert className="size-4" />{getApiErrorMessage(search.error, 'Retrieval is unavailable.')}</div>}
    {!search.isPending && result && !result.results.length && <div className="flex items-center gap-2 text-xs text-muted-foreground"><Database className="size-4" />No published evidence matched this query.</div>}
    {result?.rerank_status === 'fallback' && <div role="status" className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs"><CircleAlert className="size-4" />Reranker unavailable. Showing safe hybrid fallback ({result.fallback_reason}).</div>}
    {result?.rerank_status === 'completed' && <p className="text-xs text-muted-foreground">{result.rerank_provider} / {result.rerank_model} / {result.rerank_duration_ms?.toFixed(1)} ms</p>}
    {result?.results.length ? <div className="space-y-3">{result.results.map((item) => <article key={`${item.revision_id}:${item.chunk_id}`} className="rounded-md border p-3"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{item.title}</h3>{item.exact_match && <Badge variant="success">Exact match</Badge>}<Badge variant="neutral">Final {item.final_context_rank ?? item.combined_rank}</Badge></div><p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{item.content}</p><div className="mt-3 grid gap-2 text-[0.6875rem] text-muted-foreground sm:grid-cols-4"><span>Hybrid rank {item.original_hybrid_rank ?? item.combined_rank}</span><span>Rerank {item.rerank_score?.toFixed(4) ?? '-'} / rank {item.rerank_rank ?? '-'}</span><span>Semantic {item.semantic_score?.toFixed(4) ?? '-'} / rank {item.semantic_rank ?? '-'}</span><span>Lexical {item.lexical_score?.toFixed(4) ?? '-'} / rank {item.lexical_rank ?? '-'}</span></div><p className="mt-2 text-[0.6875rem] text-muted-foreground">{item.selection_reason || 'hybrid_rank'} / Revision {item.revision_id} / {item.source || 'manual source'}{item.page ? ` / page ${item.page}` : ''}</p></article>)}</div> : null}
  </CardContent></Card>;
}
