"""Verify the 16–18 debate entry, credential exchange and microphone lifecycle with simulated audio."""
import json
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from smoke import server
from pupil_navigation import start_lesson, open_stage

ROOT = Path(__file__).resolve().parents[1]
FAKE_AUDIO = """() => {
  window.calls = {microphones: 0, stopped: 0, connections: 0, closed: 0};
  const realTimer = window.setTimeout.bind(window);
  window.setTimeout = (callback, ms, ...args) => {
    if (ms === 300000) window.expireDebate = callback;
    return realTimer(callback, ms, ...args);
  };
  navigator.mediaDevices.getUserMedia = async () => {
    calls.microphones++;
    const track = { stop() { calls.stopped++; } };
    return { getTracks: () => [track], getAudioTracks: () => [track] };
  };
  window.RTCPeerConnection = class {
    constructor() { calls.connections++; window.fixturePeer = this; }
    addTrack() {}
    createDataChannel() {}
    async createOffer() { return {sdp: "fixture-offer"}; }
    async setLocalDescription() {}
    async setRemoteDescription() { this.connectionState = "connected"; this.onconnectionstatechange(); }
    close() { calls.closed++; }
  };
}"""


def run(browser, base):
    with browser.new_context(locale='en', reduced_motion='reduce') as context:
        context.add_init_script('(' + FAKE_AUDIO + ')()')
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        tokens, audio = [], []
        def service(route):
            tokens.append((parse_qs(urlsplit(route.request.url).query), route.request.headers))
            route.fulfill(status=200, json={'value':'fixture-ephemeral'})
        def provider(route):
            audio.append(route.request.headers)
            route.fulfill(status=200, content_type='application/sdp', body='fixture-answer')
        page.route('**/api/realtime/session*', service)
        page.route('https://api.openai.com/v1/realtime/calls', provider)
        for lang in ('de','fr','it','rm','en'):
            local = 'Lokaler C11-Server'
            if lang != 'de':
                local = json.loads((ROOT/f'ui/locales/interface-{lang}.json').read_text())[local]
            for age in (8,15,16,17,18):
                page.goto(f'{base}/?lang={lang}&dossier=2&age={age}')
                if lang == 'de' and age == 8:
                    start_lesson(page,8)
                expect(page.locator('#mode')).to_have_text(local)
                open_stage(page, 'coach')
                assert page.locator('#voice-open').is_visible() == (age >= 16)
                page.locator('#nav-open').click()
                assert page.locator('#voice-top').is_visible() == (age >= 16)
                page.keyboard.press('Escape')
                assert page.evaluate('calls.microphones') == 0
                if age < 16:
                    assert not page.locator('#voice').is_visible()
                    continue
                page.locator('#voice-open').click()
                expect(page.locator('#voice')).to_be_visible()
                assert page.locator('#voice .debate-steps li').count()==3
                assert page.locator('#voice-consent').is_visible()
                assert page.locator('#api-key').get_attribute('type')=='password'
                page.keyboard.press('Escape')
        for ending in ('stop','close','timeout','disconnect','back','profile'):
            if ending == 'back':
                open_stage(page, 'quellen')
                open_stage(page, 'coach')
            page.locator('#voice-open').click()
            page.locator('#api-key').fill('fixture-speaker')
            page.locator('#voice-start').click()
            assert page.evaluate('calls.microphones')==len(tokens)
            page.locator('#voice-consent').check()
            page.locator('#voice-start').click()
            expect(page.locator("#voice-state")).to_contain_text("Microphone on")
            assert tokens[-1][0]=={'lang':['en'],'age':['18'],'dossier':['2']}
            assert tokens[-1][1]['authorization']=='Bearer fixture-speaker'
            assert audio[-1]['authorization']=='Bearer fixture-ephemeral'
            assert page.locator('#api-key').input_value()==''
            assert 'fixture-speaker' not in page.evaluate('JSON.stringify(localStorage)+JSON.stringify(sessionStorage)+location.href')
            if ending=='stop':
                page.locator('#voice-stop').click()
                assert 'microphone is off' in page.locator('#voice-state').inner_text()
                page.keyboard.press('Escape')
            elif ending=='close':
                page.keyboard.press('Escape')
            elif ending=='timeout':
                page.evaluate('expireDebate()')
                assert 'microphone' in page.locator('#voice-state').inner_text().lower()
                page.keyboard.press('Escape')
            elif ending=='disconnect':
                page.evaluate("() => { fixturePeer.connectionState = 'disconnected'; fixturePeer.onconnectionstatechange(); }")
                expect(page.locator('#voice-state')).to_contain_text('microphone is off')
                page.keyboard.press('Escape')
            elif ending == 'back':
                page.go_back()
                expect(page.locator('#quellen')).to_be_visible()
                expect(page.locator('#voice')).to_be_hidden()
                open_stage(page, 'coach')
            else:
                page.evaluate("() => { pick.age = 15; return change(); }")
                expect(page.locator('#voice')).to_be_hidden()
                expect(page.locator('#voice-open')).to_be_hidden()
            assert page.evaluate("calls.stopped === calls.microphones && calls.closed === calls.connections")
        page.goto(f'{base}/?lang=en&age=17&dossier=2')
        expect(page.locator('#mode')).to_have_text('Local C11 server')
        open_stage(page, 'coach')
        page.evaluate("""() => {
          const audio = navigator.mediaDevices.getUserMedia;
          navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
            window.allowMicrophone = async () => resolve(await audio());
          });
        }""")
        page.locator('#voice-open').click()
        page.locator('#api-key').fill('fixture-never-sent')
        page.locator('#voice-consent').check()
        page.locator('#voice-start').click()
        requests_before_close = len(tokens)
        page.keyboard.press('Escape')
        page.evaluate('allowMicrophone()')
        assert page.evaluate('calls.microphones === 1 && calls.stopped === 1')
        assert page.locator('#api-key').input_value() == ''
        assert len(tokens) == requests_before_close
        assert not errors, errors


if __name__=='__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('GERECHT_CHROMIUM'))
        try:
            with server(ROOT/'build/gerecht') as port:
                run(browser, f'http://127.0.0.1:{port}')
        finally:
            browser.close()
    print('Five locales, profile age gates, consent, synthetic audio, scoped credential routing and microphone shutdown passed.')
