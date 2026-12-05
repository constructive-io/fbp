test('publishes the one graph schema, from @fbp/spec', () => {
  expect(require('./dist/graph.schema.json')).toEqual(require('../spec/graph.schema.json'));
});
