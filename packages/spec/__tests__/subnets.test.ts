import {
  createSubnet,
  defineSubnet,
  definitionType,
  deriveInterface,
  derivePorts,
  derivePropDefinitions,
  findDefinition,
  findRefs,
  getNode,
  type Graph,
  insertNode,
  instanceToSubnet,
  moveNode,
  paramsLayout,
  paramsSchema,
  paramValues,
  promoteParam,
  type PropDef,
  renameNode,
  setParam,
  subnetToDefinition,
  unpromoteParam
} from '../src';

// The definition of the leaf node whose parameter gets promoted.
const rateDef: PropDef = {
  name: 'value',
  type: 'number',
  default: 0,
  description: 'Tax rate applied to the price',
  schema: { minimum: 0, maximum: 1 }
};

/** price -> calc (price * rate) -> total (price + tax) -> receipt */
const flat: Graph = {
  nodes: [
    { name: 'price', type: 'const:number', props: [{ name: 'value', value: 100 }] },
    { name: 'rate', type: 'const:number', props: [{ name: 'value', value: 0.2 }] },
    { name: 'calc', type: 'math:multiply' },
    { name: 'total', type: 'math:add' },
    { name: 'receipt', type: 'ui:output' }
  ],
  edges: [
    { src: { node: 'price', port: 'value' }, dst: { node: 'calc', port: 'a' } },
    { src: { node: 'rate', port: 'value' }, dst: { node: 'calc', port: 'b' } },
    { src: { node: 'calc', port: 'product' }, dst: { node: 'total', port: 'a' } },
    { src: { node: 'price', port: 'value' }, dst: { node: 'total', port: 'b' } },
    { src: { node: 'total', port: 'sum' }, dst: { node: 'receipt', port: 'value' } }
  ]
};

describe('building a subnet', () => {
  const graph = createSubnet(flat, '/', 'pricing', ['rate', 'calc', 'total']);

  it('collapses nodes into a subnet and turns crossing wires into ports', () => {
    expect(graph).toEqual({
      nodes: [
        { name: 'price', type: 'const:number', props: [{ name: 'value', value: 100 }] },
        {
          name: 'pricing',
          type: 'core:subnet',
          nodes: [
            { name: 'input_a', type: 'core:graphInput', props: [{ name: 'portName', value: 'a' }] },
            { name: 'rate', type: 'const:number', props: [{ name: 'value', value: 0.2 }] },
            { name: 'calc', type: 'math:multiply' },
            { name: 'total', type: 'math:add' },
            { name: 'output_sum', type: 'core:graphOutput', props: [{ name: 'portName', value: 'sum' }] }
          ],
          edges: [
            { src: { node: 'input_a', port: 'value' }, dst: { node: 'calc', port: 'a' } },
            { src: { node: 'rate', port: 'value' }, dst: { node: 'calc', port: 'b' } },
            { src: { node: 'calc', port: 'product' }, dst: { node: 'total', port: 'a' } },
            { src: { node: 'input_a', port: 'value' }, dst: { node: 'total', port: 'b' } },
            { src: { node: 'total', port: 'sum' }, dst: { node: 'output_sum', port: 'value' } }
          ]
        },
        { name: 'receipt', type: 'ui:output' }
      ],
      edges: [
        { src: { node: 'price', port: 'value' }, dst: { node: 'pricing', port: 'a' } },
        { src: { node: 'pricing', port: 'sum' }, dst: { node: 'receipt', port: 'value' } }
      ]
    });
  });

  it('derives the ports of the subnet from its boundary nodes', () => {
    expect(derivePorts(getNode(graph, '/pricing'))).toEqual({
      inputs: [{ name: 'a' }],
      outputs: [{ name: 'sum' }]
    });
  });

  it('refuses a name that is taken, a missing node and a boundary node', () => {
    expect(() => createSubnet(flat, '/', 'price', ['calc'])).toThrow('already exists');
    expect(() => createSubnet(flat, '/', 'pricing', ['nope'])).toThrow('not found');
    expect(() => createSubnet(graph, '/pricing', 'inner', ['input_a'])).toThrow('Boundary node');
  });

  it('refuses a selection that would loop or strand a reference', () => {
    // rate -> calc -> total: leaving calc outside would wire it both into and out of the subnet
    expect(() => createSubnet(flat, '/', 'pricing', ['rate', 'total'])).toThrow('"calc" sits between');

    const referenced: Graph = {
      ...flat,
      nodes: [...flat.nodes, { name: 'label', type: 'ui:text', props: [{ name: 'text', value: { ref: './rate' } }] }]
    };
    expect(() => createSubnet(referenced, '/', 'pricing', ['rate', 'calc'])).toThrow('"/label" refers to "/rate"');
    expect(() => createSubnet(referenced, '/', 'pricing', ['rate', 'calc', 'label'])).not.toThrow();
  });
});

describe('promoting a parameter', () => {
  const subnet = createSubnet(flat, '/', 'pricing', ['rate', 'calc', 'total']);
  const promoted = promoteParam(subnet, '/pricing/rate', 'value', {
    definition: rateDef,
    as: 'rate',
    label: 'Tax rate',
    group: 'Tax'
  });

  it('adds a graphProp to the subnet and points the inner prop at it', () => {
    expect(getNode(promoted, '/pricing/prop_rate')).toEqual({
      name: 'prop_rate',
      type: 'core:graphProp',
      props: [
        { name: 'propName', value: 'rate' },
        { name: 'dataType', value: 'number' },
        { name: 'schema', value: { minimum: 0, maximum: 1 } },
        { name: 'default', value: 0.2 },
        { name: 'description', value: 'Tax rate applied to the price' },
        { name: 'label', value: 'Tax rate' },
        { name: 'group', value: 'Tax' }
      ]
    });
    expect(getNode(promoted, '/pricing/rate').props).toEqual([
      { name: 'value', value: { ref: './prop_rate' } }
    ]);
  });

  it('derives the parameter of the subnet; nothing is stored on the subnet node', () => {
    expect(derivePropDefinitions(getNode(promoted, '/pricing'))).toEqual([
      {
        name: 'rate',
        type: 'number',
        schema: { minimum: 0, maximum: 1 },
        default: 0.2,
        description: 'Tax rate applied to the price',
        label: 'Tax rate',
        group: 'Tax'
      }
    ]);
    expect(getNode(promoted, '/pricing').props).toBeUndefined();
  });

  it('stores a value on the subnet only when it differs from the default', () => {
    const [rate] = derivePropDefinitions(getNode(promoted, '/pricing'));

    const set = setParam(promoted, '/pricing', rate, 0.5);
    expect(getNode(set, '/pricing').props).toEqual([{ name: 'rate', value: 0.5 }]);
    expect(paramValues(getNode(set, '/pricing'), [rate])).toEqual({ rate: 0.5 });

    const reset = setParam(set, '/pricing', rate, 0.2);
    expect(getNode(reset, '/pricing').props).toBeUndefined();
    expect(paramValues(getNode(reset, '/pricing'), [rate])).toEqual({ rate: 0.2 });

    expect(() => setParam(promoted, '/pricing', rate, 2)).toThrow('"rate" must be at most 1');
    expect(() => setParam(promoted, '/pricing', rate, 'high')).toThrow('"rate" must be a number');
  });

  it('links a second node to a parameter that is already promoted', () => {
    const withSecond = promoteParam(
      { ...promoted, nodes: promoted.nodes.map(n => n.name === 'pricing'
        ? { ...n, nodes: [...n.nodes, { name: 'shown', type: 'const:number' }] }
        : n) },
      '/pricing/shown', 'value', { as: 'rate' }
    );
    const pricing = getNode(withSecond, '/pricing');
    expect(pricing.nodes.filter(n => n.type === 'core:graphProp')).toHaveLength(1);
    expect(getNode(withSecond, '/pricing/shown').props).toEqual([
      { name: 'value', value: { ref: './prop_rate' } }
    ]);
  });

  it('unpromotes: the inner node keeps the value the subnet had', () => {
    const [rate] = derivePropDefinitions(getNode(promoted, '/pricing'));
    const set = setParam(promoted, '/pricing', rate, 0.5);
    expect(getNode(unpromoteParam(set, '/pricing', 'rate'), '/pricing')).toEqual({
      ...getNode(subnet, '/pricing'),
      nodes: getNode(subnet, '/pricing').nodes.map(n =>
        n.name === 'rate' ? { ...n, props: [{ name: 'value', value: 0.5 }] } : n)
    });
    expect(unpromoteParam(promoted, '/pricing', 'rate')).toEqual(subnet);
  });

  describe('through nested subnets', () => {
    // Wrap the pricing subnet in a checkout subnet and promote the rate again.
    const nested = promoteParam(
      createSubnet(promoted, '/', 'checkout', ['pricing']),
      '/checkout/pricing', 'rate',
      { definition: derivePropDefinitions(getNode(promoted, '/pricing'))[0], as: 'taxRate' }
    );

    it('promotes one level at a time', () => {
      expect(getNode(nested, '/checkout/pricing').props).toEqual([
        { name: 'rate', value: { ref: './prop_taxRate' } }
      ]);
      expect(deriveInterface(getNode(nested, '/checkout'))).toEqual({
        inputs: [{ name: 'a' }],
        outputs: [{ name: 'sum' }],
        props: [{
          name: 'taxRate',
          type: 'number',
          schema: { minimum: 0, maximum: 1 },
          default: 0.2,
          description: 'Tax rate applied to the price',
          label: 'Tax rate',
          group: 'Tax'
        }]
      });
    });

    it('keeps references valid when the subnets are renamed or moved', () => {
      const before = findRefs(nested).map(site => site.ref);
      const renamed = renameNode(renameNode(nested, '/checkout', 'cart'), '/cart/pricing', 'tax');
      expect(findRefs(renamed).map(site => [site.node, site.ref, site.target.path])).toEqual([
        ['/cart/tax', './prop_taxRate', '/cart/prop_taxRate'],
        ['/cart/tax/rate', './prop_rate', '/cart/tax/prop_rate']
      ]);
      expect(findRefs(renamed).map(site => site.ref)).toEqual(before);
    });

    it('rewrites the references that point at a renamed or moved node', () => {
      const renamed = renameNode(nested, '/checkout/pricing/prop_rate', 'prop_tax');
      expect(getNode(renamed, '/checkout/pricing/rate').props).toEqual([
        { name: 'value', value: { ref: './prop_tax' } }
      ]);

      // Moving the inner node up a level keeps it pointed at the same parameter.
      const moved = moveNode(nested, '/checkout/pricing/rate', '/checkout');
      expect(getNode(moved, '/checkout/rate').props).toEqual([
        { name: 'value', value: { ref: './pricing/prop_rate' } }
      ]);

      // Absolute references are rewritten in place.
      const absolute: Graph = {
        nodes: [
          { name: 'camera', type: 'scene:camera', props: [{ name: 'focus', value: 35 }] },
          { name: 'lens', type: 'scene:lens', props: [{ name: 'length', value: { ref: '/camera.focus' } }] }
        ],
        edges: []
      };
      expect(getNode(renameNode(absolute, '/camera', 'cam'), '/lens').props).toEqual([
        { name: 'length', value: { ref: '/cam.focus' } }
      ]);
    });

    it('becomes a reusable node definition (a digital asset)', () => {
      const definition = subnetToDefinition(getNode(nested, '/checkout'), {
        context: 'js', category: 'shop', name: 'checkout'
      });
      expect(definition.inputs).toEqual([{ name: 'a' }]);
      expect(definition.props.map(p => p.name)).toEqual(['taxRate']);
      expect(definition.graph.nodes).toBe(getNode(nested, '/checkout').nodes);
    });

    it('is stored once in the graph and used by instances of its type', () => {
      const set = setParam(nested, '/checkout', derivePropDefinitions(getNode(nested, '/checkout'))[0], 0.5);
      const defined = defineSubnet(set, '/checkout', { context: 'js', category: 'shop', name: 'checkout' });

      // the subnet is now a plain node: a type (and its context, as this graph has none) and the parameter values it had
      expect(getNode(defined, '/checkout')).toEqual({
        name: 'checkout', type: 'shop:checkout', context: 'js', props: [{ name: 'taxRate', value: 0.5 }]
      });
      // its graph lives in the definitions, with the interface read from the boundary nodes
      expect(defined.definitions).toHaveLength(1);
      const definition = findDefinition(defined, getNode(defined, '/checkout'));
      expect(definition.props.map(p => p.name)).toEqual(['taxRate']);
      expect(definition.graph.nodes).toEqual(getNode(set, '/checkout').nodes);

      // another instance is only a node of that type
      const two = insertNode(defined, '/', { name: 'checkout2', type: definitionType(definition), context: 'js' });
      expect(findDefinition(two, getNode(two, '/checkout2'))).toBe(definition);
      expect(() => defineSubnet(two, '/checkout2', definition)).toThrow('is not a subnet');

      // one instance can become its own editable subnet again
      const inline = instanceToSubnet(two, '/checkout');
      // the graph names no context, so the subnet keeps the definition's
      expect(getNode(inline, '/checkout')).toEqual({ ...getNode(set, '/checkout'), context: 'js' });
      expect(getNode(inline, '/checkout2').type).toBe('shop:checkout');
    });

    it('a stored definition converts back to a subnet, with nested definitions hoisted to the root table', () => {
      const identity = { context: 'web', category: 'shop', name: 'card' };
      const helper = { context: 'web', category: 'shop', name: 'helper', inputs: [] as [], outputs: [] as [], props: [] as [] };
      const graph: Graph = {
        name: 'g',
        context: 'js',
        nodes: [{ name: 'card', type: 'core:subnet', context: 'web', edges: [], nodes: [
          { name: 'prop_title', type: 'core:graphProp', props: [{ name: 'propName', value: 'title' }] },
          { name: 'text', type: 'shop:helper', props: [{ name: 'value', value: { ref: './prop_title' } }] }
        ] }],
        edges: []
      };
      const defined = defineSubnet(graph, '/card', identity);
      // a definition may carry the definitions its own graph uses
      const [card] = defined.definitions;
      const stored: Graph = { ...defined, definitions: [{ ...card, graph: { ...card.graph, definitions: [helper] } }] };

      const inline = instanceToSubnet(stored, '/card');
      // the inner context is kept, and the nested definition is hoisted into the one root table
      expect(getNode(inline, '/card')).toEqual(getNode(graph, '/card'));
      expect(inline.definitions).toEqual([card, helper]);
      expect(subnetToDefinition(getNode(inline, '/card'), identity)).toEqual(card);

      // inside a subnet of another context, the subnet names its own even when it matches the root's
      const page: Graph = {
        name: 'p',
        context: 'web',
        definitions: [card],
        nodes: [{ name: 'data', type: 'core:subnet', context: 'js', edges: [], nodes: [{ name: 'card', type: 'shop:card', context: 'web' }] }],
        edges: []
      };
      expect(getNode(instanceToSubnet(page, '/data/card'), '/data/card').context).toBe('web');
    });

    it('a definition stands alone: outside references are refused, absolute ones made relative', () => {
      const graph: Graph = {
        name: 'g',
        context: 'js',
        nodes: [
          { name: 'settings', type: 'const:number', props: [{ name: 'value', value: 7 }] },
          { name: 'inner', type: 'core:subnet', edges: [], nodes: [
            { name: 'prop_x', type: 'core:graphProp', props: [{ name: 'propName', value: 'x' }] },
            { name: 'n', type: 'const:number', props: [{ name: 'value', value: { ref: '/inner/prop_x' } }] }
          ] },
          { name: 'leaky', type: 'core:subnet', edges: [], nodes: [
            { name: 'n', type: 'const:number', props: [{ name: 'value', value: { ref: '../settings.value' } }] }
          ] }
        ],
        edges: []
      };
      const defined = defineSubnet(graph, '/inner', { context: 'js', category: 'my', name: 'inner' });
      expect(defined.definitions[0].graph.nodes[1].props).toEqual([{ name: 'value', value: { ref: './prop_x' } }]);
      expect(() => defineSubnet(defined, '/leaky', { context: 'js', category: 'my', name: 'leaky' }))
        .toThrow('outside the subnet');
      expect(() => defineSubnet(defined, '/leaky', { context: 'js', category: 'my', name: 'inner' }))
        .toThrow('already exists');
    });
  });
});

describe('parameter panel', () => {
  // A contact subnet: the stored graphProp nodes are the only source of the form.
  const contact = {
    name: 'contact',
    type: 'core:subnet',
    nodes: [
      { name: 'prop_first', type: 'core:graphProp', props: [
        { name: 'propName', value: 'firstName' },
        { name: 'dataType', value: 'string' },
        { name: 'label', value: 'First name' },
        { name: 'group', value: 'Name' },
        { name: 'row', value: 'name' },
        { name: 'required', value: true }
      ] },
      { name: 'prop_last', type: 'core:graphProp', props: [
        { name: 'propName', value: 'lastName' },
        { name: 'dataType', value: 'string' },
        { name: 'label', value: 'Last name' },
        { name: 'group', value: 'Name' },
        { name: 'row', value: 'name' }
      ] },
      { name: 'prop_title', type: 'core:graphProp', props: [
        { name: 'propName', value: 'title' },
        { name: 'dataType', value: 'string' },
        { name: 'default', value: 'Ms' },
        { name: 'options', value: ['Ms', 'Mr', 'Dr'] },
        { name: 'group', value: 'Name' },
        { name: 'order', value: 0 }
      ] },
      { name: 'prop_age', type: 'core:graphProp', props: [
        { name: 'propName', value: 'age' },
        { name: 'dataType', value: 'integer' },
        { name: 'default', value: 30 },
        { name: 'schema', value: { minimum: 0, maximum: 120 } },
        { name: 'group', value: 'Details' }
      ] },
      { name: 'prop_notes', type: 'core:graphProp', props: [
        { name: 'propName', value: 'notes' },
        { name: 'dataType', value: 'string' }
      ] }
    ],
    edges: [] as never[]
  };
  const defs = derivePropDefinitions(contact);

  it('lays parameters out in sections and rows', () => {
    expect(paramsLayout(defs)).toEqual({
      sections: [
        { title: 'Name', rows: [['title'], ['firstName', 'lastName']] },
        { title: 'Details', rows: [['age']] },
        { rows: [['notes']] }
      ]
    });
  });

  it('describes the values as a JSON Schema with the layout hints under x-ui', () => {
    expect(paramsSchema(defs)).toEqual({
      type: 'object',
      properties: {
        title: {
          type: 'string',
          default: 'Ms',
          enum: ['Ms', 'Mr', 'Dr'],
          'x-ui': { order: 0, props: { group: 'Name' } }
        },
        firstName: {
          type: 'string',
          title: 'First name',
          'x-ui': { label: 'First name', props: { group: 'Name', row: 'name' } }
        },
        lastName: {
          type: 'string',
          title: 'Last name',
          'x-ui': { label: 'Last name', props: { group: 'Name', row: 'name' } }
        },
        age: {
          type: 'integer',
          default: 30,
          minimum: 0,
          maximum: 120,
          'x-ui': { props: { group: 'Details' } }
        },
        notes: { type: 'string' }
      },
      required: ['firstName']
    });
  });

  it('reads the form values: stored props over defaults, references resolved by the host', () => {
    const node = {
      name: 'contact',
      type: 'core:subnet',
      props: [
        { name: 'firstName', value: 'Ada' },
        { name: 'age', value: { ref: '../prop_age' } }
      ]
    };
    expect(paramValues(node, defs)).toEqual({
      title: 'Ms', firstName: 'Ada', age: { ref: '../prop_age' }
    });
    expect(paramValues(node, defs, () => 36)).toEqual({ title: 'Ms', firstName: 'Ada', age: 36 });
  });
});
