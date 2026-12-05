export interface NodeMeta {
  x?: number;
  y?: number;
  description?: string;
}
export interface PortRef {
  node: string;
  port: string;
}
export interface Edge {
  src: PortRef;
  dst: PortRef;
  channel?: string;
}
export interface Ref {
  ref: string;
}
export interface Literal {
  literal: any;
}
export interface PropValue {
  name: string;
  type?: string;
  value?: any;
}
export interface Node {
  name: string;
  type: string;
  context?: string;
  meta?: NodeMeta;
  props?: PropValue[];
  nodes?: Node[];
  edges?: Edge[];
}
export interface Graph {
  name?: string;
  context?: string;
  nodes: Node[];
  edges: Edge[];
  definitions?: NodeDefinition[];
  meta?: NodeMeta;
}
export interface PortDef {
  name: string;
  type?: string;
  schema?: {
    [key: string]: unknown;
  };
  multi?: boolean;
  optional?: boolean;
  description?: string;
}
export interface PropDef {
  name: string;
  type?: string;
  schema?: {
    [key: string]: unknown;
  };
  default?: any;
  description?: string;
  label?: string;
  group?: string;
  order?: number;
  row?: string;
  required?: boolean;
  options?: string[];
}
export interface NodeDefinition {
  context: string;
  name: string;
  category: string;
  inputs?: PortDef[];
  outputs?: PortDef[];
  props?: PropDef[];
  graph?: Graph;
  volatile?: boolean;
  runtime?: string;
  icon?: string;
  description?: string;
}