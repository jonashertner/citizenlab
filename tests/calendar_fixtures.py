"""Obtain dated door and classroom fixtures from the actual public Worker projections."""
from functools import lru_cache
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]


@lru_cache(maxsize=5)
def worker_cases(language):
    script = """
        import { calendarRequest } from "./cloud/calendar.mjs";
        const lang = process.argv[1];
        const data = {};
        for (const section of ["calendar", "lab"]) {
          data[section] = [];
          for (let i = 1; i <= 24; i++) {
            const url = 'https://fixture.invalid/api/' + section + '/cases/' + i + '?lang=' + lang;
            const result = calendarRequest(new Request(url), Date.UTC(2027, 0, 1));
            if (!result.ok) throw Error(result.status);
            data[section].push(await result.json());
          }
        }
        console.log(JSON.stringify(data));
    """
    return json.loads(subprocess.check_output(
        ['node', '--input-type=module', '-e', script, language], cwd=ROOT))
