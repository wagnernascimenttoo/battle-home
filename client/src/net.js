// Cliente WebSocket com reconexão automática na mesma sala.
export class Net extends EventTarget {
  constructor() {
    super();
    this.ws = null;
    this.session = JSON.parse(sessionStorage.getItem('bh.session') || 'null');
    this.seq = 0;
    this.closedByUser = false;
    this.rtt = 0;
  }

  url() {
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.closedByUser = false;
      const ws = new WebSocket(this.url());
      this.ws = ws;
      ws.onopen = () => {
        this._ping = setInterval(() => this.send({ t: 'ping', at: performance.now() }), 3000);
        resolve();
      };
      ws.onerror = () => reject(new Error('Sem conexão com o servidor.'));
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.t === 'joined') {
          this.session = { code: msg.code, token: msg.token, playerId: msg.playerId };
          sessionStorage.setItem('bh.session', JSON.stringify(this.session));
        }
        if (msg.t === 'pong') this.rtt = Math.round(performance.now() - msg.at);
        this.dispatchEvent(new CustomEvent(msg.t, { detail: msg }));
      };
      ws.onclose = () => {
        clearInterval(this._ping);
        this.dispatchEvent(new Event('disconnected'));
        if (!this.closedByUser && this.session) setTimeout(() => this.resume(), 1500);
      };
    });
  }

  async ensure() {
    if (this.ws?.readyState === 1) return;
    await this.connect();
  }

  async resume() {
    if (!this.session) return;
    try {
      await this.connect();
      this.send({ t: 'rejoin', code: this.session.code, token: this.session.token });
    } catch { setTimeout(() => this.resume(), 3000); }
  }

  send(msg) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  async create(name, mode) { await this.ensure(); this.send({ t: 'create', name, mode }); }
  async join(code, name) { await this.ensure(); this.send({ t: 'join', code, name }); }

  fire(observation) {
    const seq = ++this.seq;
    this.send({ t: 'fire', seq, observation });
    return seq;
  }

  leave() {
    this.send({ t: 'leave' });
    this.closedByUser = true;
    this.session = null;
    sessionStorage.removeItem('bh.session');
    this.ws?.close();
  }

  on(type, fn) { this.addEventListener(type, (e) => fn(e.detail)); }
}
