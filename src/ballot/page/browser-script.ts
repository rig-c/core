import { embeddedJson, PLAYER_LINE, PLAYER_SCRIPT_URL } from '../../preview.ts';
import { REASON_CODE_MEANINGS, TIE, TIE_REASON_CODES, VOTE_SPEC, WINNER_REASON_CODES, type BallotManifest } from '../protocol.ts';

export function ballotScript(manifest: BallotManifest, filename: string, configs: Record<string, unknown>[]): string {
  // What the page hands to the browser: the labels, the digests and the
  // animation. `source` is deliberately NOT in here — it lives in the manifest
  // element, which the page never reads, so no code path can put a path on the
  // screen by accident.
  const ballotData = {
    spec: VOTE_SPEC,
    ballot: manifest.ballot,
    animation: manifest.animation,
    candidates: manifest.candidates.map((c) => ({ label: c.label, digest: c.digest })),
    player: PLAYER_LINE,
    filename,
    reasonCodes: {
      winner: WINNER_REASON_CODES.map((code) => ({ code, meaning: REASON_CODE_MEANINGS[code] })),
      tie: TIE_REASON_CODES.map((code) => ({ code, meaning: REASON_CODE_MEANINGS[code] })),
    },
  };

  return `<script>
(function () {
  var data = ${embeddedJson(ballotData)};
  var configs = ${embeddedJson(configs)};
  var status = document.getElementById('rigc-status');
  var state = {
    status: 'loading',
    message: null,
    ballot: data.ballot,
    players: {},
    ready: [],
    failed: [],
    choice: null,
    at: null,
    result: null
  };
  window.rigcBallot = state;

  function say(kind, message) {
    state.status = kind;
    state.message = message;
    status.textContent = message;
    status.setAttribute('data-state', kind);
  }

  // ---- the players ---------------------------------------------------------
  if (typeof window.spine === 'undefined' || typeof window.spine.SpinePlayer !== 'function') {
    say('error', 'The Spine Web Player did not load from ${PLAYER_SCRIPT_URL} — this page needs a network connection the first time it is opened.');
  } else {
    for (var i = 0; i < data.candidates.length; i++) {
      (function (label, config) {
        config.success = function (player) {
          state.players[label] = player;
          if (state.ready.indexOf(label) === -1) state.ready.push(label);
          if (state.failed.length === 0 && state.ready.length === data.candidates.length) {
            say('ready', state.ready.join(' and ') + ' are playing in Spine Web Player ${PLAYER_LINE} — every pixel they draw is embedded in this file.');
          }
        };
        config.error = function (player, message) {
          state.failed.push(label + ': ' + String(message));
          say('error', state.failed.join('\\n'));
        };
        try {
          new window.spine.SpinePlayer('rigc-player-' + label, config);
        } catch (err) {
          state.failed.push(label + ': ' + String(err && err.message ? err.message : err));
          say('error', state.failed.join('\\n'));
        }
      })(data.candidates[i].label, configs[i]);
    }
  }

  // One button, every pane: comparing spacing means seeing the same instant of
  // two animations, and two players started seconds apart never show it.
  document.getElementById('restart').addEventListener('click', function () {
    if (data.animation === null) return;
    for (var label in state.players) {
      var player = state.players[label];
      try {
        if (player.paused) player.play();
        player.setAnimation(data.animation, true);
      } catch (err) {
        say('error', label + ': ' + String(err && err.message ? err.message : err));
      }
    }
  });

  // ---- the vote ------------------------------------------------------------
  var reasonSelect = document.getElementById('reason-code');
  var reasonText = document.getElementById('reason');
  var egress = document.getElementById('egress');
  var jsonBox = document.getElementById('json');
  var buttons = [].slice.call(document.querySelectorAll('.choice'));

  function fillReasonCodes(choice) {
    var codes = choice === ${JSON.stringify(TIE)} ? data.reasonCodes.tie : data.reasonCodes.winner;
    reasonSelect.textContent = '';
    for (var i = 0; i < codes.length; i++) {
      var option = document.createElement('option');
      option.value = codes[i].code;
      option.textContent = codes[i].code + ' — ' + codes[i].meaning;
      reasonSelect.appendChild(option);
    }
  }

  // Written key by key rather than left to JSON.stringify's argument order so
  // the shape is the one \`rigc vote --record\` documents, and two votes on one
  // ballot differ only where they disagree.
  //
  // \`at\` is stamped when the CHOICE is made and then held still, so editing the
  // wording of a reason for a minute does not keep moving the moment the vote
  // was cast.
  function resultJson() {
    return JSON.stringify({
      spec: data.spec,
      ballot: data.ballot,
      animation: data.animation,
      candidates: data.candidates,
      choice: state.choice,
      reasonCode: reasonSelect.value,
      reason: reasonText.value,
      at: state.at,
      player: data.player
    }, null, 2) + '\\n';
  }

  var downloadUrl = null;
  function refresh() {
    if (state.choice === null) return;
    var text = resultJson();
    state.result = text;
    jsonBox.value = text;
    egress.hidden = false;
    document.getElementById('filename').textContent = data.filename;
    document.getElementById('record-command').textContent =
      'rigc vote --record ' + data.filename + ' --ballot <this file>';
    var link = document.getElementById('download');
    if (downloadUrl !== null) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.href = downloadUrl;
    link.setAttribute('download', data.filename);
  }

  buttons.forEach(function (button) {
    button.addEventListener('click', function () {
      var choice = button.getAttribute('data-choice');
      var changed = choice !== state.choice;
      state.choice = choice;
      if (changed || state.at === null) state.at = new Date().toISOString();
      buttons.forEach(function (other) {
        other.setAttribute('aria-pressed', String(other === button));
      });
      if (changed) fillReasonCodes(choice);
      refresh();
    });
  });
  reasonSelect.addEventListener('change', refresh);
  reasonText.addEventListener('input', refresh);

  // \`navigator.clipboard\` is undefined on a file:// page in Chromium — it is not
  // a secure context — so the button falls back to selecting the textarea, and
  // the textarea is there in the first place so a manual copy always works.
  document.getElementById('copy').addEventListener('click', function () {
    var said = document.getElementById('copy-said');
    function ok() { said.textContent = 'copied'; }
    function no() { said.textContent = 'could not copy — select the text below and copy it'; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(jsonBox.value).then(ok, fallback);
    } else {
      fallback();
    }
    function fallback() {
      try {
        jsonBox.focus();
        jsonBox.select();
        if (document.execCommand('copy')) ok(); else no();
      } catch (err) { no(); }
    }
  });

  fillReasonCodes(null);
})();
</script>`;
}
