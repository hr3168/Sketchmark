"""Offline cut list. Times in the index are [start, end) on the original file."""
from pathlib import Path
import json

def ms(value):
    hours, minutes, seconds = map(int, value.split(':'))
    return ((hours * 60 + minutes) * 60 + seconds) * 1000


PLAN = json.loads(Path(__file__).with_name('coding_plan.json').read_text(encoding='utf-8'))
for item in PLAN.values():
    for field in ('start','end','duration'):
        item[field] = ms(item[field])
TOLERANCE = 3000
STEP = 15000


def cuts(code, duration):
    spec = PLAN[code]
    if abs(spec['duration'] - duration) > TOLERANCE or not 0 < spec['start'] < spec['end'] < duration:
        raise ValueError('视频时长与计划不符，请选完整原片。 / Check full video duration.')
    ranges = [(spec['start'], spec['end']), (0, spec['start']), (spec['end'], duration)]
    for part, (start,end) in enumerate(ranges):
        yield dict(code=code, part=part, subset='Remain' if part else spec['subset'],
                   coder=spec['coder'] if part else '', start=start, end=end)


def verify_link(v, link):
    if not isinstance(link,dict) or str(link.get('code')) not in PLAN:
        raise ValueError('Invalid plan')
    for cut in cuts(str(link['code']),v['duration']):
        if cut==link and cut['start']==v['start'] and cut['end']==v['end'] and v['step']==STEP:
            return cut
    raise ValueError('Invalid plan segment')
