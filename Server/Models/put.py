

# Welcome to server function builder
# Default api's
# flask      Library for http response structure

import flask
import json

def main():
    method = flask.request.method

    data = {"result": "Basic response"}
    response = flask.Response(json.dumps(data), mimetype="application/json")
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS, DELETE, PUT"
    response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
    response.status_code = 200

    return response
