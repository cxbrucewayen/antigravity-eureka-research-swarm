import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { handleSwarmAction, handlePostMessage } from '../plugin/hooks/swarm-mcp-server.mjs';
import { boardDirPath } from '../plugin/hooks/lib-board-store.mjs';

export function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ers32-'));
  const cwd = path.join(tmp, 'ws');
  fs.mkdirSync(cwd);
  const board = boardDirPath(cwd);
  const env = { ...process.env };
  Object.assign(process.env, { SWARM_STATE_ROOT: path.join(tmp, 'state'), EUREKA_MOCK_RUNNERS_JSON: '{}',
    EUREKA_DISABLE_DETACHED_REACTOR: '1', EUREKA_SWARM_TURN_TIMEOUT_MS: '12000' });
  delete process.env.EUREKA_SWARM_CONTROL_KEY;
  t.after(() => {
    for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env);
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  });
  const act = (action, args = {}) => handleSwarmAction({ cwd, action, ...args });
  const post = text => handlePostMessage({ cwd, text });
  const mock = code => {
    const runner = path.join(tmp, 'runner.mjs');
    fs.writeFileSync(runner, `import fs from 'node:fs'; import path from 'node:path';
      const {EUREKA_SWARM_ROLE:role,EUREKA_SWARM_BOARD_DIR:dir}=process.env;
      const prompt=fs.readFileSync(0,'utf8');
      const trace=(x)=>fs.appendFileSync(path.join(dir,'trace'),x+'\\n');
      const reply=text=>console.log(JSON.stringify({thread_id:'sess-'+role,text}));
      ${code}`);
    process.env.EUREKA_MOCK_RUNNERS_JSON = JSON.stringify({ codex: runner });
  };
  const trace = () => fs.existsSync(path.join(board, 'trace')) ? fs.readFileSync(path.join(board, 'trace'),'utf8') : '';
  return { cwd, board, tmp, act, post, mock, trace };
}
