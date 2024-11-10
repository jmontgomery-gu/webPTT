#version 300 es

in vec3 aVertexPosition;
in vec2 aVertexTextureCoords;

uniform mat4 uMVMatrix;
uniform mat4 uPMatrix;

out vec2 vTextureCoord;
out vec2 LongLat;

void main(void) 
{
        LongLat = aVertexPosition.xy * 3.14159 / 180.0;   // Converting to radians for map projection slope adjustment
        vTextureCoord = aVertexTextureCoords;
        gl_Position = uPMatrix * uMVMatrix * vec4(aVertexPosition, 1.0);
}
