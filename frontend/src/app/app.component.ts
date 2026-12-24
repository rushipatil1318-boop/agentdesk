import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { ApiService, Approval, ChatReply, Stats } from './api.service';

interface Turn { who: 'you' | 'agent'; text: string; reply?: ChatReply; }

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [FormsModule, DecimalPipe],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  readonly api = inject(ApiService);

  // login form
  username = 'C001';
  password = '';
  loginError = signal('');

  // customer chat
  message = '';
  turns = signal<Turn[]>([]);
  sending = signal(false);

  // reviewer console
  pending = signal<Approval[]>([]);
  stats = signal<Stats | null>(null);
  busyId = signal<number | null>(null);
  notice = signal('');

  readonly counters = computed(() => Object.entries(this.stats()?.counters ?? {}).sort());

  login(): void {
    this.loginError.set('');
    this.api.login(this.username.trim(), this.password).subscribe({
      next: r => { this.password = ''; if (r.role === 'reviewer') this.refresh(); },
      error: e => this.loginError.set(e.status === 429 ? 'Too many attempts, wait a minute.' : 'Wrong username or password.')
    });
  }

  logout(): void { this.api.logout(); this.turns.set([]); this.pending.set([]); this.stats.set(null); }

  send(): void {
    const text = this.message.trim();
    if (!text || this.sending()) return;
    this.turns.update(t => [...t, { who: 'you', text }]);
    this.message = '';
    this.sending.set(true);
    this.api.chat(text).subscribe({
      next: r => { this.turns.update(t => [...t, { who: 'agent', text: r.reply, reply: r }]); this.sending.set(false); },
      error: e => {
        const msg = e.status === 429 ? 'You are sending too fast. Please wait a moment.' : 'The agent could not answer right now.';
        this.turns.update(t => [...t, { who: 'agent', text: msg }]); this.sending.set(false);
      }
    });
  }

  refresh(): void {
    this.api.approvals().subscribe(a => this.pending.set(a));
    this.api.stats().subscribe(s => this.stats.set(s));
  }

  decide(a: Approval, decision: 'approve' | 'reject'): void {
    this.busyId.set(a.id);
    this.api.decide(a.id, decision).subscribe({
      next: () => { this.notice.set(`Refund #${a.id} ${decision === 'approve' ? 'approved' : 'rejected'}.`); this.busyId.set(null); this.refresh(); },
      error: e => { this.notice.set(e.status === 409 ? `Refund #${a.id} was already decided.` : `Could not update refund #${a.id}.`); this.busyId.set(null); this.refresh(); }
    });
  }
}
