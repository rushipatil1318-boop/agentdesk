import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, tap } from 'rxjs';

export type Role = 'customer' | 'reviewer';

export interface Step { tool: string; verdict: string; rule: string | null; executed: boolean; }
export interface ChatReply {
  reply: string; outcome: string; trace_id: string; steps: Step[]; pending_approval_id: number | null;
}
export interface Approval {
  id: number; order_id: string; amount: number; reason: string; status: string;
  created_on: string; decided_by: string | null;
}
export interface Stats { counters: Record<string, number>; latency_ms: { count: number; p50: number | null; p95: number | null }; }

// Talks to the AgentDesk FastAPI backend. The console is served by the same app under /console,
// so relative URLs work without CORS. The token lives in memory only and is gone after a reload.
@Injectable({ providedIn: 'root' })
export class ApiService {
  readonly token = signal<string | null>(null);
  readonly role = signal<Role | null>(null);
  readonly user = signal<string>('');

  constructor(private http: HttpClient) {}

  private auth(): { headers: HttpHeaders } {
    return { headers: new HttpHeaders({ Authorization: `Bearer ${this.token() ?? ''}` }) };
  }

  login(username: string, password: string): Observable<{ access_token: string; role: Role }> {
    return this.http.post<{ access_token: string; role: Role }>('/auth/token', { username, password }).pipe(
      tap(r => { this.token.set(r.access_token); this.role.set(r.role); this.user.set(username); }));
  }

  logout(): void { this.token.set(null); this.role.set(null); this.user.set(''); }

  chat(message: string): Observable<ChatReply> {
    return this.http.post<ChatReply>('/chat', { message }, this.auth());
  }

  approvals(status = 'pending_approval'): Observable<Approval[]> {
    return this.http.get<Approval[]>(`/approvals?status=${encodeURIComponent(status)}`, this.auth());
  }

  decide(id: number, decision: 'approve' | 'reject'): Observable<unknown> {
    return this.http.post(`/approvals/${id}/decision`, { decision, reviewer: this.user() }, this.auth());
  }

  stats(): Observable<Stats> { return this.http.get<Stats>('/stats', this.auth()); }
}
