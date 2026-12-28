"""Puts the findings of a scanner on the page of the run, readable without an account. Warns about a high finding that is not explained in chain/SECURITY-REVIEW.md."""
import json, re, sys
tool, files = sys.argv[1], sys.argv[2:]
found = []  # level, name, places
if tool == 'slither':
    seen = {}
    for f in files:
        d = json.load(open(f, encoding='utf8'))
        if not d['success']: sys.exit('Slither did not finish: ' + str(d['error'])[:500])
        for x in d['results']['detectors']: seen.setdefault((x['impact'], x['check']), set()).add(x['description'].split('\n')[0].strip())
    found = [(k[0], k[1], sorted(v)) for k, v in seen.items()]
else:
    d = json.load(open(files[0], encoding='utf8'))
    for level in ('high', 'low'):
        for x in (d.get(level + '_issues') or {}).get('issues', []):
            found.append((level.capitalize(), x.get('detector_name') or x['title'], [f"{i['contract_path']}:{i['line_no']}" for i in x['instances']]))
order = ['High', 'Medium', 'Low', 'Informational', 'Optimization']
found.sort(key=lambda x: order.index(x[0]))
text = '\n'.join(f'{a} | {b} | {len(c)} | ' + '; '.join(c[:12]) for a, b, c in found) or 'nothing found'
print(text)
esc = lambda s: s.replace('%', '%25').replace('\r', '').replace('\n', '%0A')
for i in range(0, min(len(text), 27000), 3000): print(f'::notice title={tool} {i // 3000 + 1}::' + esc(text[i:i + 3000]))
known = open('chain/SECURITY-REVIEW.md', encoding='utf8').read()
new = [b for a, b, c in found if a == 'High' and f'`{b}`' not in known]
if new: print('::warning title=Not explained yet::High findings to look at: ' + ', '.join(new))
