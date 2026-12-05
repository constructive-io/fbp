test('includes the graph schema in the publish directory', () => {
  expect(require('./dist/graph.schema.json')).toEqual(require('./graph.schema.json'));
});
