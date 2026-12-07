import type { Graph, PropDef } from '@fbp/spec';
import { derivePropDefinitions, isSubnet, isRef, plainValue, storedValue } from '@fbp/spec';
import { clsx } from 'clsx';
import React, { useCallback, useEffect, useMemo, useRef,useState } from 'react';

import { useGraph, useScopedGraph,useSelection } from '../context/GraphContext';
import { BOUNDARY_NODE_KINDS, getPortNameFromBoundary,isBoundaryNode } from '../types';
import { CodeEditor } from './CodeEditor';

// Type for evaluate function passed from parent
type EvaluateFn = (graph: Graph, options: { definitions: any[]; outputNode: string; outputPort: string }) => Promise<any>;

interface PropertiesPanelProps {
  evaluationResult?: unknown;
  onRefreshEvaluation?: () => void;
  evaluateFn?: EvaluateFn;
  definitions?: any[];
}

export function PropertiesPanel({ evaluationResult: externalResult, onRefreshEvaluation, evaluateFn, definitions }: PropertiesPanelProps) {
  const { state, dispatch, getDefinition, getShortName, isChannelReference } = useGraph();
  const { selection } = useSelection();
  const { nodes: scopedNodes, edges: scopedEdges } = useScopedGraph();
  const [internalResult, setInternalResult] = useState<unknown>(undefined);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);
  
  // Hooks for editable node names - must be called unconditionally
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState('');
  const nameInputRef = useRef<HTMLInputElement>(null);
  
  // Use internal result if we have evaluateFn, otherwise use external result
  const evaluationResult = evaluateFn ? internalResult : externalResult;

  const selectedNodeIds = Array.from(selection.nodeIds);
  
  // Get the selected node for evaluation (use scoped nodes for current scope level)
  const selectedNodeId = selectedNodeIds.length === 1 ? selectedNodeIds[0] : null;
  const selectedNode = selectedNodeId ? scopedNodes.find(n => n.name === selectedNodeId) : null;
  const isOutputNode = selectedNode?.type === 'core:graphOutput';
  
  // Compute boundary node info (safe even when no node selected)
  // Boundary nodes are identified by their type property, not by name prefix
  const nodeName = selectedNode?.name || '';
  const nodeIsBoundary = selectedNode ? isBoundaryNode(selectedNode) : false;
  // For boundary nodes, the editable name is the portName/propName property value
  const editableNameValue = nodeIsBoundary && selectedNode 
    ? (getPortNameFromBoundary(selectedNode) || nodeName)
    : nodeName;
  
  // Sync editedName when selected node changes
  useEffect(() => {
    setEditedName(editableNameValue);
    setIsEditingName(false);
  }, [editableNameValue]);
  
  // Focus input when editing starts
  useEffect(() => {
    if (isEditingName && nameInputRef.current) {
      nameInputRef.current.focus();
      nameInputRef.current.select();
    }
  }, [isEditingName]);
  
  // Handlers for name editing
  // For boundary nodes, we update the portName/propName property instead of renaming the node
  const handleNameSubmit = useCallback(() => {
    if (editedName && editedName !== editableNameValue && nodeName && selectedNode) {
      if (nodeIsBoundary) {
        // Update the portName or propName property
        const propName = selectedNode.type === BOUNDARY_NODE_KINDS.prop ? 'propName' : 'portName';
        dispatch({ type: 'SET_NODE_PROP', nodeId: nodeName, propName, value: editedName });
      } else {
        dispatch({ type: 'RENAME_NODE', oldName: nodeName, newName: editedName });
      }
    }
    setIsEditingName(false);
  }, [editedName, editableNameValue, nodeIsBoundary, nodeName, selectedNode, dispatch]);
  
  const handleNameKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleNameSubmit();
    } else if (e.key === 'Escape') {
      setEditedName(editableNameValue);
      setIsEditingName(false);
    }
  }, [handleNameSubmit, editableNameValue]);
  
  // Construct a scoped graph for evaluation (works at any cwd level)
  const scopedGraph = useMemo((): Graph => {
    return {
      name: state.cwd === '/' ? state.graph.name : `scope:${state.cwd}`,
      context: state.graph.context,
      nodes: scopedNodes,
      edges: scopedEdges,
      definitions: state.graph.definitions
    };
  }, [state.cwd, state.graph.name, state.graph.context, state.graph.definitions, scopedNodes, scopedEdges]);
  
  // Evaluate when output node is selected and we have evaluateFn
  const handleEvaluate = useCallback(async () => {
    if (!evaluateFn || !definitions || !selectedNodeId || !isOutputNode) return;
    
    setIsEvaluating(true);
    try {
      // Use scopedGraph instead of state.graph for evaluation at current cwd level
      const result = await evaluateFn(scopedGraph, {
        definitions,
        outputNode: selectedNodeId,
        outputPort: 'value'
      });
      setInternalResult(result);
    } catch (e) {
      console.error('Evaluation error:', e);
      setInternalResult(undefined);
    } finally {
      setIsEvaluating(false);
    }
  }, [evaluateFn, definitions, selectedNodeId, isOutputNode, scopedGraph]);
  
  // Auto-evaluate when output node is selected
  useEffect(() => {
    if (isOutputNode && evaluateFn && definitions) {
      handleEvaluate();
    } else if (!isOutputNode) {
      setInternalResult(undefined);
    }
  }, [selectedNodeId, isOutputNode, evaluateFn, definitions]);
  
  // Handle refresh - use internal evaluation if available, otherwise external
  // Always spin for a minimum duration so user gets visual feedback even on fast evaluations
  const handleRefresh = useCallback(() => {
    setIsSpinning(true);
    const minSpinTime = 400; // minimum spin duration in ms
    const spinStart = Date.now();

    const stopSpinning = () => {
      const elapsed = Date.now() - spinStart;
      const remaining = Math.max(0, minSpinTime - elapsed);
      setTimeout(() => setIsSpinning(false), remaining);
    };

    if (evaluateFn && definitions) {
      handleEvaluate().finally(stopSpinning);
    } else if (onRefreshEvaluation) {
      onRefreshEvaluation();
      stopSpinning();
    } else {
      stopSpinning();
    }
  }, [evaluateFn, definitions, handleEvaluate, onRefreshEvaluation]);
  
  if (selectedNodeIds.length === 0) {
    return (
      <div className="p-4 text-zinc-400 text-sm">
        Select a node to view its properties
      </div>
    );
  }

  if (selectedNodeIds.length > 1) {
    return (
      <div className="p-4 text-zinc-400 text-sm">
        {selectedNodeIds.length} nodes selected
      </div>
    );
  }

  const nodeId = selectedNodeIds[0];
  const node = scopedNodes.find(n => n.name === nodeId);
  
  if (!node) return null;

  const definition = getDefinition(node.type);
  // A subnet's props are the parameters its graph promotes; a forEach adds seed, key and bind.
  const propDefs = isSubnet(node) ? derivePropDefinitions(node) : definition?.props || [];

  const getPropValue = (propName: string): unknown => {
    const prop = node.props?.find(p => p.name === propName);
    return prop?.value;
  };

  const handlePropChange = (propName: string, value: unknown) => {
    dispatch({ type: 'SET_NODE_PROP', nodeId, propName, value });
  };

  return (
    <div className="flex flex-col h-full bg-zinc-950 border-l border-zinc-800">
      <div className="p-3 border-b border-zinc-800">
        <div className="text-xs text-zinc-500 mb-1">Node</div>
        <div className="font-semibold text-white flex items-center gap-1">
          {nodeIsBoundary && selectedNode && (
            <span className="text-zinc-500">{selectedNode.type}:</span>
          )}
          {nodeIsBoundary ? (
            isEditingName ? (
              <input
                ref={nameInputRef}
                type="text"
                value={editedName}
                onChange={(e) => setEditedName(e.target.value)}
                onBlur={handleNameSubmit}
                onKeyDown={handleNameKeyDown}
                className="bg-zinc-900 border border-blue-500 rounded px-1 py-0.5 text-white text-sm focus:outline-none"
                style={{ width: `${Math.max(editedName.length, 5) * 8 + 16}px` }}
              />
            ) : (
              <span 
                onClick={() => setIsEditingName(true)}
                className="cursor-pointer hover:bg-zinc-800 px-1 py-0.5 rounded"
                title="Click to edit name"
              >
                {editableNameValue}
              </span>
            )
          ) : (
            <span>{node.name}</span>
          )}
        </div>
        <div className="text-xs text-zinc-400 mt-1 font-mono">{node.type}</div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        <div className="text-xs text-zinc-500 uppercase tracking-wider mb-3">Properties</div>
        
        {propDefs.length === 0 ? (
          <div className="text-zinc-500 text-sm">No properties defined</div>
        ) : (
          <div className="space-y-4">
            {propDefs.map(propDef => (
              <PropertyField
                key={`${nodeId}:${propDef.name}`}
                definition={propDef}
                value={getPropValue(propDef.name)}
                onChange={(value) => handlePropChange(propDef.name, value)}
                isChannelRef={isChannelReference(getPropValue(propDef.name))}
                nodeType={node.type}
              />
            ))}
          </div>
        )}

        {node.type === 'core:graphOutput' && (
          <div className="mt-6 pt-4 border-t border-zinc-800">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs text-zinc-500 uppercase tracking-wider">Evaluated Result</span>
              <button
                onClick={handleRefresh}
                disabled={isSpinning}
                className={clsx(
                  'p-1.5 rounded transition-colors',
                  isSpinning
                    ? 'text-blue-400'
                    : 'hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                )}
                title="Re-evaluate graph"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={isSpinning ? 'animate-spin' : ''}
                >
                  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                  <path d="M16 21h5v-5" />
                </svg>
              </button>
            </div>
            {isEvaluating ? (
              <div className="text-zinc-500 text-sm">Evaluating...</div>
            ) : evaluationResult !== undefined ? (
              <div className="bg-zinc-900 rounded p-3 overflow-auto max-h-64">
                {typeof evaluationResult === 'number' ? (
                  <span className="text-2xl font-mono text-green-400">{evaluationResult}</span>
                ) : (
                  <pre className="text-xs text-zinc-300 font-mono whitespace-pre-wrap">
                    {JSON.stringify(evaluationResult, null, 2)}
                  </pre>
                )}
              </div>
            ) : (
              <div className="text-zinc-500 text-sm">Click refresh to evaluate</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A number edited as text: a valid edit sets the prop, an empty one unsets it,
 * an unfinished one ("1e") is flagged and kept as text.
 */
function NumberField({ value, className, onChange }: { value: unknown; className: string; onChange: (value: unknown) => void }) {
  const show = (v: unknown) => (v === undefined || v === null ? '' : String(v));
  const [text, setText] = useState(() => show(value));
  const [invalid, setInvalid] = useState(false);
  const committed = useRef(value);

  useEffect(() => {
    if (value === committed.current) return;
    committed.current = value;
    setText(show(value));
    setInvalid(false);
  }, [value]);

  const handleChange = (next: string) => {
    setText(next);
    const parsed = next.trim() === '' ? undefined : Number(next);
    if (parsed !== undefined && !Number.isFinite(parsed)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    committed.current = parsed;
    onChange(parsed);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(e) => handleChange(e.target.value)}
      aria-invalid={invalid}
      className={clsx(className, invalid && 'border-red-500')}
    />
  );
}

/**
 * A JSON value edited as text: a valid edit sets the prop, an empty one unsets
 * it (showing `fallback`, the plain default), an invalid one is flagged and
 * kept as text. The value is data, so one shaped like a reference is stored
 * wrapped in `{ literal }`; a prop that holds a reference keeps holding one.
 */
function JsonField({ value, fallback, onChange }: { value: unknown; fallback?: unknown; onChange: (value: unknown) => void }) {
  const show = (v: unknown) => {
    const shown = v === undefined ? fallback : plainValue(v);
    return shown === undefined ? '' : JSON.stringify(shown);
  };
  const [text, setText] = useState(() => show(value));
  const [invalid, setInvalid] = useState(false);
  const committed = useRef(value);

  useEffect(() => {
    if (value === committed.current) return;
    committed.current = value;
    setText(show(value));
    setInvalid(false);
  }, [value]);

  const handleChange = (next: string) => {
    setText(next);
    let parsed: unknown;
    if (next.trim() !== '') {
      try {
        parsed = JSON.parse(next);
      } catch {
        setInvalid(true);
        return;
      }
    }
    setInvalid(false);
    const keepsRef = isRef(committed.current) && isRef(parsed);
    const stored = parsed === undefined || keepsRef ? parsed : storedValue(parsed);
    committed.current = stored;
    onChange(stored);
  };

  return (
    <input
      type="text"
      value={text}
      onChange={(e) => handleChange(e.target.value)}
      aria-invalid={invalid}
      className={clsx(
        'w-full px-2 py-1.5 rounded bg-zinc-900 border font-mono',
        'text-white text-sm focus:outline-none',
        invalid ? 'border-red-500' : 'border-zinc-700 focus:border-blue-500'
      )}
    />
  );
}

interface PropertyFieldProps {
  definition: PropDef;
  value: unknown;
  onChange: (value: unknown) => void;
  isChannelRef: boolean;
  nodeType?: string;
}

function PropertyField({ definition, value, onChange, isChannelRef, nodeType }: PropertyFieldProps) {
  const displayValue = value ?? definition.default ?? '';
  
  // Check if this property should use a code editor (e.g., GraphQL document field)
  const isGraphQLDocument = nodeType === 'graphql:request' && definition.name === 'document';
  const isCodeField = isGraphQLDocument;

  const renderInput = () => {
    switch (definition.type?.toLowerCase()) {
    case 'boolean':
      return (
        <button
          onClick={() => onChange(!displayValue)}
          className={clsx(
            'w-10 h-5 rounded-full transition-colors relative',
            displayValue ? 'bg-blue-500' : 'bg-zinc-700'
          )}
        >
          <span
            className={clsx(
              'absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform',
              displayValue ? 'left-5' : 'left-0.5'
            )}
          />
        </button>
      );

    case 'number':
    case 'float':
    case 'integer':
    case 'int':
      return (
        <NumberField
          value={displayValue}
          onChange={onChange}
          className={clsx(
            'w-full px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700',
            'text-white text-sm focus:outline-none focus:border-blue-500',
            isChannelRef && 'font-mono text-purple-400'
          )}
        />
      );

    case 'json':
    case 'object':
    case 'array':
      return <JsonField value={value} fallback={definition.default} onChange={onChange} />;

    case 'enum':
    case 'select':
      const options = (definition as any).options || [];
      return (
        <select
          value={displayValue as string}
          onChange={(e) => onChange(e.target.value)}
          className="w-full px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-white text-sm focus:outline-none focus:border-blue-500"
        >
          {options.map((opt: string) => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
      );

    default:
      // Use CodeEditor for GraphQL document and other code fields
      if (isCodeField) {
        return (
          <CodeEditor
            value={displayValue as string}
            onChange={onChange}
            language={isGraphQLDocument ? 'graphql' : 'javascript'}
            placeholder={isGraphQLDocument ? 'query { ... }' : ''}
          />
        );
      }
        
      return (
        <input
          type="text"
          value={displayValue as string}
          onChange={(e) => onChange(e.target.value)}
          className={clsx(
            'w-full px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700',
            'text-white text-sm focus:outline-none focus:border-blue-500',
            isChannelRef && 'font-mono text-purple-400'
          )}
        />
      );
    }
  };

  return (
    <div>
      <label className="flex items-center justify-between mb-1.5">
        <span className="text-sm text-zinc-300">{definition.name}</span>
        {isChannelRef && (
          <span className="text-xs px-1.5 py-0.5 rounded bg-purple-900 text-purple-300">
            ref
          </span>
        )}
      </label>
      {renderInput()}
      {definition.description && (
        <p className="text-xs text-zinc-500 mt-1">{definition.description}</p>
      )}
    </div>
  );
}
