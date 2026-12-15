# Recipe: assertions per test file

`noback init` writes this ratchet already, wherever test files exist: `assertions` counts what each test file checks (`expect(`, `assert`, `self.assertEqual(`, `pytest.raises(`, `t.Errorf(`, `assert_eq!(`), per file, and may only go up.

So an assertion deleted, a test body emptied, or a test file renamed so that the runner no longer loads it stops the check:

```
✖ assertions
    src/total.test.ts   2 → 1
```

A test file renamed to another test file passes, since its count moves with it.

What it cannot see: an assertion that checks nothing (`expect(true).toBe(true)`), a test written to pass for the one input it is given, an assertion deleted in a file that gained another. For those, see [mutation.md](mutation.md): a mutant that survives is code the tests do not really check.

To change what counts, edit `pattern` and the `in` globs of `assertions` in `noback.json`. The pattern is a text search, and its globs reach only test files, so ordinary code is never counted.
