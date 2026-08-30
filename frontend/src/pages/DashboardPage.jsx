import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';
import { api } from '../api.js';

const STAGES = ['new', 'contacted', 'qualified', 'won', 'lost'];

// Mirrors backend src/deals/deals.state-machine.ts - the server is the
// source of truth and re-validates on every request; this just keeps the
// UI from offering buttons that would obviously be rejected.
const ALLOWED_TRANSITIONS = {
  new: ['contacted', 'lost'],
  contacted: ['qualified', 'lost'],
  qualified: ['won', 'lost'],
  won: [],
  lost: [],
};

function formatMoney(cents) {
  return `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
}

export default function DashboardPage() {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();

  const [summary, setSummary] = useState(null);
  const [deals, setDeals] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [contactForm, setContactForm] = useState({ name: '', email: '', phone: '', company: '' });
  const [dealForm, setDealForm] = useState({ title: '', contactId: '', valueCents: '' });

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [summaryRes, dealsRes, contactsRes] = await Promise.all([
        api.dashboardSummary(token),
        api.listDeals(token),
        api.listContacts(token),
      ]);
      setSummary(summaryRes);
      setDeals(dealsRes);
      setContacts(contactsRes);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function onLogout() {
    logout();
    navigate('/login');
  }

  async function onCreateContact(e) {
    e.preventDefault();
    setError('');
    try {
      await api.createContact(token, contactForm);
      setContactForm({ name: '', email: '', phone: '', company: '' });
      refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onCreateDeal(e) {
    e.preventDefault();
    setError('');
    try {
      await api.createDeal(token, {
        title: dealForm.title,
        contactId: dealForm.contactId,
        valueCents: Number(dealForm.valueCents) || 0,
      });
      setDealForm({ title: '', contactId: '', valueCents: '' });
      refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onTransition(dealId, stage) {
    setError('');
    try {
      await api.transitionDeal(token, dealId, stage);
      refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  const dealsByStage = STAGES.reduce((acc, stage) => {
    acc[stage] = deals.filter((d) => d.stage === stage);
    return acc;
  }, {});

  return (
    <div className="dashboard">
      <header className="topbar">
        <div>
          <h1>CRM Lite</h1>
          <span className="muted">
            Signed in as {user?.name} ({user?.role})
          </span>
        </div>
        <button onClick={onLogout}>Log out</button>
      </header>

      {error && <div className="error">{error}</div>}
      {loading && <p>Loading...</p>}

      {summary && (
        <section className="summary-row">
          <div className="stat-tile">
            <span className="stat-label">Total deals</span>
            <span className="stat-value">{summary.totalDeals}</span>
          </div>
          <div className="stat-tile">
            <span className="stat-label">Open pipeline value</span>
            <span className="stat-value">{formatMoney(summary.openPipelineValueCents)}</span>
          </div>
          <div className="stat-tile">
            <span className="stat-label">Won value</span>
            <span className="stat-value">{formatMoney(summary.wonValueCents)}</span>
          </div>
        </section>
      )}

      <section className="forms-row">
        <form className="card" onSubmit={onCreateContact}>
          <h2>New contact</h2>
          <input
            placeholder="Name"
            value={contactForm.name}
            onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
            required
          />
          <input
            placeholder="Email"
            type="email"
            value={contactForm.email}
            onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
          />
          <input
            placeholder="Phone"
            value={contactForm.phone}
            onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
          />
          <input
            placeholder="Company"
            value={contactForm.company}
            onChange={(e) => setContactForm({ ...contactForm, company: e.target.value })}
          />
          <button type="submit">Add contact</button>
        </form>

        <form className="card" onSubmit={onCreateDeal}>
          <h2>New deal</h2>
          <input
            placeholder="Title"
            value={dealForm.title}
            onChange={(e) => setDealForm({ ...dealForm, title: e.target.value })}
            required
          />
          <select
            value={dealForm.contactId}
            onChange={(e) => setDealForm({ ...dealForm, contactId: e.target.value })}
            required
          >
            <option value="">Select contact...</option>
            {contacts.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            placeholder="Value (cents)"
            type="number"
            min="0"
            value={dealForm.valueCents}
            onChange={(e) => setDealForm({ ...dealForm, valueCents: e.target.value })}
            required
          />
          <button type="submit" disabled={contacts.length === 0}>
            Add deal
          </button>
          {contacts.length === 0 && <p className="hint">Add a contact first.</p>}
        </form>
      </section>

      <section className="pipeline">
        {STAGES.map((stage) => (
          <div className="stage-column" key={stage}>
            <h3>
              {stage} <span className="count">{dealsByStage[stage].length}</span>
            </h3>
            {dealsByStage[stage].map((deal) => (
              <div className="deal-card" key={deal._id}>
                <div className="deal-title">{deal.title}</div>
                <div className="deal-value">{formatMoney(deal.valueCents)}</div>
                <div className="deal-actions">
                  {ALLOWED_TRANSITIONS[stage].map((next) => (
                    <button key={next} className="ghost" onClick={() => onTransition(deal._id, next)}>
                      &rarr; {next}
                    </button>
                  ))}
                  {ALLOWED_TRANSITIONS[stage].length === 0 && (
                    <span className="terminal-label">terminal</span>
                  )}
                </div>
              </div>
            ))}
            {dealsByStage[stage].length === 0 && <p className="empty">No deals</p>}
          </div>
        ))}
      </section>
    </div>
  );
}
